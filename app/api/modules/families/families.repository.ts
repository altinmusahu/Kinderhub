import { BillingRepository } from "../billing/billing.repository"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { CUSTODY_CATEGORY, hasCustodyFile, needsCustodyFile, type CustodyDoc } from "@/lib/custody"
import type { CreateFamiliesDto, Families, FamilyDetail, FamilyWithDetails, UpdateFamiliesDto } from "./families.types"

/** Custody documents in the tenant (optionally for some families), for deriving "custody file uploaded". */
async function findCustodyDocs(tenantId: string, familyId?: string, parentIds: string[] = []): Promise<CustodyDoc[]> {
  let q = supabaseAdmin.from("documents").select("family_id, parent_id, category")
    .eq("tenant_id", tenantId).eq("category", CUSTODY_CATEGORY)
  if (familyId) {
    q = parentIds.length > 0
      ? q.or(`family_id.eq.${familyId},parent_id.in.(${parentIds.join(",")})`)
      : q.eq("family_id", familyId)
  }
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return (data ?? []) as CustodyDoc[]
}

/**
 * Balance per family in minor units: issued (non-draft, non-void) invoices − payments. Computed,
 * no longer read from families.balance (which is not written any more; dropped later).
 */
async function familyBalances(tenantId: string, familyIds?: string[]): Promise<Map<string, number>> {
  const { invoices, payments } = await BillingRepository.balanceRows(tenantId, familyIds)
  const out = new Map<string, number>()
  for (const i of invoices) out.set(i.family_id, (out.get(i.family_id) ?? 0) + Number(i.total_minor))
  for (const p of payments) out.set(p.family_id, (out.get(p.family_id) ?? 0) - Number(p.amount_minor))
  return out
}

export const FamiliesRepository = {
  async findAll(tenantId: string): Promise<Families[]> {
    const { data, error } = await supabaseAdmin
      .from("families")
      .select("*")
      .eq("tenant_id", tenantId)
    if (error) throw new Error(error.message)
    return data
  },

  async findAllWithDetails(tenantId: string): Promise<FamilyWithDetails[]> {
    const { data, error } = await supabaseAdmin
      .from("families")
      .select(`
        id, name, status, plan, created_at,
        parents ( id, family_id, firstname, lastname, has_legal_custody ),
        kids ( id )
      `)
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
    if (error) throw new Error(error.message)
    const [custodyDocs, balances] = await Promise.all([findCustodyDocs(tenantId), familyBalances(tenantId)])

    return (data ?? []).map((f: any) => {
      const parents = Array.isArray(f.parents) ? f.parents : []
      const primary = parents[0] ?? null
      return {
        id:                 f.id,
        name:               f.name,
        status:             f.status,
        plan:               f.plan,
        balance:            (balances.get(f.id) ?? 0) / 100,
        created_at:         f.created_at,
        primary_contact:    primary ? `${primary.firstname} ${primary.lastname}` : null,
        kids_count:         Array.isArray(f.kids) ? f.kids.length : 0,
        needs_custody_file: needsCustodyFile(parents, custodyDocs),
      }
    })
  },

  async findByIdWithDetails(id: string, tenantId: string): Promise<FamilyDetail | null> {
    const { data, error } = await supabaseAdmin
      .from("families")
      .select(`
        id, name, status, plan, created_at,
        parents ( id, firstname, lastname, phone_number, address, pick_up, is_active, date_of_birth, personal_number, created_at, email, work_phone_number, has_legal_custody, custody_notes, preferred_language, family_id ),
        kids    ( id, firstname, lastname, date_of_birth, gender, personal_number, class_id )
      `)
      .eq("id", id)
      .eq("tenant_id", tenantId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) return null
    const rawParents = Array.isArray(data.parents)
      ? [...data.parents].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
      : []
    const [custodyDocs, balances] = await Promise.all([
      findCustodyDocs(tenantId, data.id, rawParents.map((p) => p.id)),
      familyBalances(tenantId, [data.id]),
    ])
    const parents = rawParents.map((p) => ({ ...p, custody_file_uploaded: hasCustodyFile(p, custodyDocs) }))
    return {
      id:                 data.id,
      name:               data.name,
      status:             data.status,
      plan:               data.plan,
      balance:            (balances.get(data.id) ?? 0) / 100,
      created_at:         data.created_at,
      parents,
      kids:               Array.isArray(data.kids) ? data.kids : [],
      needs_custody_file: needsCustodyFile(parents, custodyDocs),
    }
  },

  /**
   * Ids of every record that belongs to a family — the family itself, its parents, its kids,
   * documents attached to any of them, and its billing records — for scoping the activity
   * feed. Null when the family isn't in the tenant.
   */
  async findActivityEntityIds(id: string, tenantId: string): Promise<string[] | null> {
    const { data: family, error: familyError } = await supabaseAdmin
      .from("families")
      .select("id")
      .eq("id", id)
      .eq("tenant_id", tenantId)
      .maybeSingle()
    if (familyError) throw new Error(familyError.message)
    if (!family) return null

    const [parentsRes, kidsRes, billingRes] = await Promise.all([
      supabaseAdmin.from("parents").select("id").eq("tenant_id", tenantId).eq("family_id", id),
      supabaseAdmin.from("kids").select("id").eq("tenant_id", tenantId).eq("family_id", id),
      supabaseAdmin.from("billing").select("id").eq("tenant_id", tenantId).eq("family_id", id),
    ])
    for (const res of [parentsRes, kidsRes, billingRes]) {
      if (res.error) throw new Error(res.error.message)
    }
    const parentIds = (parentsRes.data ?? []).map((r: { id: string }) => r.id)
    const kidIds = (kidsRes.data ?? []).map((r: { id: string }) => r.id)
    const billingIds = (billingRes.data ?? []).map((r: { id: string }) => r.id)

    const owners = [`family_id.eq.${id}`]
    if (kidIds.length) owners.push(`kid_id.in.(${kidIds.join(",")})`)
    if (parentIds.length) owners.push(`parent_id.in.(${parentIds.join(",")})`)
    const { data: docs, error: docsError } = await supabaseAdmin
      .from("documents")
      .select("id")
      .eq("tenant_id", tenantId)
      .or(owners.join(","))
    if (docsError) throw new Error(docsError.message)
    const documentIds = (docs ?? []).map((r: { id: string }) => r.id)

    return [id, ...parentIds, ...kidIds, ...documentIds, ...billingIds]
  },

  async findById(id: string, tenantId: string): Promise<Families | null> {
    const { data, error } = await supabaseAdmin
      .from("families")
      .select("*")
      .eq("id", id)
      .eq("tenant_id", tenantId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    return data
  },

  async create(payload: CreateFamiliesDto): Promise<Families> {
    const { data, error } = await supabaseAdmin
      .from("families")
      .insert([payload])
      .select()
      .single()
    if (error) throw new Error(error.message)
    return data
  },

  async update(id: string, tenantId: string, payload: UpdateFamiliesDto): Promise<Families> {
    const { data, error } = await supabaseAdmin
      .from("families")
      .update(payload)
      .eq("id", id)
      .eq("tenant_id", tenantId)
      .select()
      .single()
    if (error) throw new Error(error.message)
    return data
  },

  async delete(id: string, tenantId: string): Promise<void> {
    const { error } = await supabaseAdmin
      .from("families")
      .delete()
      .eq("id", id)
      .eq("tenant_id", tenantId)
    if (error) throw new Error(error.message)
  },
}
