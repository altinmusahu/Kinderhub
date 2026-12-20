import { supabaseAdmin } from "@/lib/supabase-admin"
import {
  normaliseContractStatus,
  type Contract, type ContractSignature, type ContractStatus, type ContractWithRelations, type CreateContractDto, type UpdateContractDto,
} from "./contracts.types"

const DOCUMENTS_BUCKET = "documents"

type RelRow = Contract & {
  families?: { name: string } | null
  kids?: { firstname: string; lastname: string } | null
  contract_templates?: { name: string } | null
}
function withRelations(row: RelRow): ContractWithRelations {
  const { families, kids, contract_templates, ...rest } = row
  return {
    ...rest,
    status: normaliseContractStatus(rest.status),
    monthly_fee_minor: rest.monthly_fee_minor ?? null,
    family_name:    families?.name ?? null,
    kid_firstname:  kids?.firstname ?? null,
    kid_lastname:   kids?.lastname ?? null,
    template_name:  contract_templates?.name ?? null,
  }
}

const SIGNED_URL_TTL = 60 * 60 * 24 * 7 // 7 days

export const ContractsRepository = {
  async findAll(tenantId: string): Promise<ContractWithRelations[]> {
    const { data, error } = await supabaseAdmin
      .from("contracts")
      .select(`
        *,
        families ( name ),
        kids ( firstname, lastname ),
        contract_templates ( name )
      `)
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
    if (error) throw new Error(error.message)
    return (data ?? []).map((row) => withRelations(row as RelRow))
  },

  async findByFamilyId(tenantId: string, familyId: string): Promise<ContractWithRelations[]> {
    const { data, error } = await supabaseAdmin
      .from("contracts")
      .select(`
        *,
        families ( name ),
        kids ( firstname, lastname ),
        contract_templates ( name )
      `)
      .eq("tenant_id", tenantId)
      .eq("family_id", familyId)
      .order("created_at", { ascending: false })
    if (error) throw new Error(error.message)
    return (data ?? []).map((row) => withRelations(row as RelRow))
  },

  async findById(id: string, tenantId: string): Promise<ContractWithRelations | null> {
    const { data, error } = await supabaseAdmin
      .from("contracts")
      .select(`
        *,
        families ( name ),
        kids ( firstname, lastname ),
        contract_templates ( name )
      `)
      .eq("id", id)
      .eq("tenant_id", tenantId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) return null
    return withRelations(data as RelRow)
  },

  async findByKidId(tenantId: string, kidId: string): Promise<ContractWithRelations[]> {
    const { data, error } = await supabaseAdmin
      .from("contracts")
      .select(`*, families ( name ), kids ( firstname, lastname ), contract_templates ( name )`)
      .eq("tenant_id", tenantId)
      .eq("kid_id", kidId)
      .order("created_at", { ascending: false })
    if (error) throw new Error(error.message)
    return (data ?? []).map((row) => withRelations(row as RelRow))
  },

  /** Moves the status only if it is still one of `from` (signing races). */
  async updateIfStatus(id: string, tenantId: string, from: readonly ContractStatus[], payload: UpdateContractDto): Promise<boolean> {
    const { data, error } = await supabaseAdmin
      .from("contracts").update(payload).eq("id", id).eq("tenant_id", tenantId).in("status", [...from]).select("id")
    if (error) throw new Error(error.message)
    return (data ?? []).length > 0
  },

  async downloadText(storagePath: string): Promise<string> {
    const { data, error } = await supabaseAdmin.storage.from("contracts").download(storagePath)
    if (error || !data) throw new Error(error?.message ?? "Contract text not found")
    return await data.text()
  },

  // ── Signatures ──────────────────────────────────────────────────────────────────────────────

  async signatures(tenantId: string, contractIds: string[]): Promise<ContractSignature[]> {
    if (contractIds.length === 0) return []
    const { data, error } = await supabaseAdmin
      .from("contract_signatures").select("id, tenant_id, contract_id, parent_id, signed_name, signed_at, ip, user_agent")
      .eq("tenant_id", tenantId).in("contract_id", contractIds).order("signed_at", { ascending: true })
    if (error) throw new Error(error.message)
    return data ?? []
  },

  /** false if this guardian already signed (unique contract_id + parent_id). */
  async insertSignature(row: Omit<ContractSignature, "id" | "signed_at"> & { signed_at: string }): Promise<boolean> {
    const { error } = await supabaseAdmin.from("contract_signatures").insert([row])
    if (error) {
      if (error.code === "23505") return false
      throw new Error(error.message)
    }
    return true
  },

  /** Guardians of the family who must sign: active parents with custody (unknown custody counts). */
  async guardians(tenantId: string, familyId: string): Promise<{ id: string; firstname: string; lastname: string; email: string | null }[]> {
    const { data, error } = await supabaseAdmin
      .from("parents").select("id, firstname, lastname, email, is_active, has_legal_custody")
      .eq("tenant_id", tenantId).eq("family_id", familyId).order("firstname", { ascending: true })
    if (error) throw new Error(error.message)
    return (data ?? [])
      .filter((p) => p.is_active !== false && p.has_legal_custody !== false)
      .map((p) => ({ id: p.id, firstname: p.firstname, lastname: p.lastname, email: p.email ?? null }))
  },

  async currency(tenantId: string, currencyId: string): Promise<{ currency: string; symbol: string | null } | null> {
    const { data, error } = await supabaseAdmin
      .from("currency").select("currency, symbol").eq("tenant_id", tenantId).eq("id", currencyId).maybeSingle()
    if (error) throw new Error(error.message)
    return data
  },

  async tenantName(tenantId: string): Promise<string | null> {
    const { data, error } = await supabaseAdmin.from("tenants").select("name").eq("id", tenantId).maybeSingle()
    if (error) throw new Error(error.message)
    return (data?.name as string | undefined) ?? null
  },

  async ownerAdminRoleIds(tenantId: string): Promise<string[]> {
    const { data, error } = await supabaseAdmin
      .from("roles").select("id, name, is_system, is_owner_role").eq("tenant_id", tenantId).eq("is_system", true)
    if (error) throw new Error(error.message)
    return (data ?? []).filter((r) => r.is_owner_role === true || r.name === "Admin").map((r) => r.id as string)
  },

  async setFamilyActiveIfProspect(tenantId: string, familyId: string): Promise<void> {
    const { error } = await supabaseAdmin
      .from("families").update({ status: "Active" }).eq("tenant_id", tenantId).eq("id", familyId).in("status", ["Prospect", "Waitlist"])
    if (error) throw new Error(error.message)
  },

  async setKidEnrolled(tenantId: string, kidId: string): Promise<void> {
    const { error } = await supabaseAdmin.from("kids").update({ status: "enrolled" }).eq("tenant_id", tenantId).eq("id", kidId)
    if (error) throw new Error(error.message)
  },

  /** The signed copy: a documents row (category 'contract') on the child and family. */
  async storeSignedCopy(args: { tenantId: string; kidId: string; familyId: string; path: string; text: string }): Promise<string> {
    const { error: upErr } = await supabaseAdmin.storage.from(DOCUMENTS_BUCKET)
      .upload(args.path, new Blob([args.text], { type: "text/plain" }), { contentType: "text/plain", upsert: true })
    if (upErr) throw new Error(upErr.message)
    const { data, error } = await supabaseAdmin.from("documents").insert([{
      tenant_id: args.tenantId, file_url: args.path, kid_id: args.kidId, family_id: args.familyId,
      user_id: null, parent_id: null, class_id: null, category: "contract",
    }]).select("id").single()
    if (error) throw new Error(error.message)
    return data.id as string
  },

  async create(payload: CreateContractDto): Promise<Contract> {
    const { data, error } = await supabaseAdmin
      .from("contracts")
      .insert([payload])
      .select()
      .single()
    if (error) throw new Error(error.message)
    return data
  },

  async update(id: string, tenantId: string, payload: UpdateContractDto): Promise<Contract> {
    const { data, error } = await supabaseAdmin
      .from("contracts")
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
      .from("contracts")
      .delete()
      .eq("id", id)
      .eq("tenant_id", tenantId)
    if (error) throw new Error(error.message)
  },

  async getSignedPdfUrl(storagePath: string): Promise<string> {
    const { data, error } = await supabaseAdmin.storage
      .from("contracts")
      .createSignedUrl(storagePath, SIGNED_URL_TTL)
    if (error) throw new Error(error.message)
    return data.signedUrl
  },

  async uploadPdf(storagePath: string, file: File | Blob, contentType = "application/pdf"): Promise<void> {
    const { error } = await supabaseAdmin.storage
      .from("contracts")
      .upload(storagePath, file, { contentType, upsert: true })
    if (error) throw new Error(error.message)
  },

  async deletePdf(storagePath: string): Promise<void> {
    await supabaseAdmin.storage.from("contracts").remove([storagePath])
  },
}
