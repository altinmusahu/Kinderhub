import { OPEN_STAGES } from "../waitlist/waitlist.types"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { CreateKidsDto, KidDiet, KidExportRow, KidProfile, Kids, KidWithClassIdNull, UpdateKidsDto } from "./kids.types"

// Explicit list, never "*": health columns (allergy, special) are excluded on purpose.
const KID_COLUMNS = "id, firstname, lastname, date_of_birth, personal_number, gender, created_at, class_id, family_id, status"

export const KidsRepository = {
  async findAll(tenantId: string): Promise<Kids[]> {
    const { data, error } = await supabaseAdmin
      .from("kids")
      .select(KID_COLUMNS)
      .eq("tenant_id", tenantId)
    if (error) throw new Error(error.message)
    return data
  },

  async findKidsByClassId(tenant_id: string, class_id: string) : Promise<Kids[]> {
    const { data, error } = await supabaseAdmin
      .from("kids")
      .select(KID_COLUMNS)
      .eq("tenant_id", tenant_id)
      .eq("class_id", class_id)

      if(error) throw new Error(error.message);

      return data;
  },

  async findKidsByClassIdNullable(tenantId: string) : Promise<KidWithClassIdNull[]> {
    const { data, error } = await supabaseAdmin
      .from("kids")
      .select("id, firstname, lastname, date_of_birth")
      .eq("tenant_id", tenantId)
      .is("class_id", null)

      if(error) {
        throw error;
      }

      return (data ?? []) as KidWithClassIdNull[];
  },

  async findById(id: string, tenantId: string): Promise<Kids | null> {
    const { data, error } = await supabaseAdmin
      .from("kids")
      .select(KID_COLUMNS)
      .eq("id", id)
      .eq("tenant_id", tenantId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    return data
  },

  async findProfile(id: string, tenantId: string): Promise<KidProfile | null> {
    const { data, error } = await supabaseAdmin
      .from("kids")
      .select(`${KID_COLUMNS}, families ( name ), classes ( name ), waitlists ( classes ( name ) )`)
      .eq("id", id)
      .eq("tenant_id", tenantId)
      // Only open enrollment rows count as "waitlisted for" (not signed / declined / withdrawn).
      .in("waitlists.stage", [...OPEN_STAGES])
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) return null
    const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null)
    const { families, classes, waitlists, ...kid } = data as unknown as Kids & {
      families: { name: string } | { name: string }[] | null
      classes: { name: string } | { name: string }[] | null
      waitlists: { classes: { name: string } | { name: string }[] | null }[] | null
    }
    return {
      ...kid,
      family_name: one(families)?.name ?? null,
      class_name: one(classes)?.name ?? null,
      waitlisted_class_names: (waitlists ?? []).map((w) => one(w.classes)?.name).filter((n): n is string => !!n),
    }
  },

  async findDiet(tenantId: string, kidId: string): Promise<KidDiet | null> {
    const { data, error } = await supabaseAdmin
      .from("kid_diet")
      .select("preferences, notes, updated_at")
      .eq("tenant_id", tenantId)
      .eq("kid_id", kidId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    return data
  },

  // find-then-branch upsert on the natural key (kid_id).
  async saveDiet(tenantId: string, kidId: string, userId: string, input: { preferences: string[]; notes: string | null }): Promise<KidDiet> {
    const existing = await KidsRepository.findDiet(tenantId, kidId)
    const payload = { ...input, updated_by: userId, updated_at: new Date().toISOString() }
    const q = existing
      ? supabaseAdmin.from("kid_diet").update(payload).eq("tenant_id", tenantId).eq("kid_id", kidId)
      : supabaseAdmin.from("kid_diet").insert({ ...payload, tenant_id: tenantId, kid_id: kidId })
    const { data, error } = await q.select("preferences, notes, updated_at").single()
    if (error) throw new Error(error.message)
    return data
  },

  async findAllForExport(tenantId: string, familyIds?: string[]): Promise<KidExportRow[]> {
    let q = supabaseAdmin
      .from("kids")
      .select("firstname, lastname, date_of_birth, gender, personal_number, classes ( name ), families ( name )")
      .eq("tenant_id", tenantId)
      .order("lastname", { ascending: true })
    if (familyIds) q = q.in("family_id", familyIds)
    const { data, error } = await q
    if (error) throw new Error(error.message)
    const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v)
    return (data ?? []).map((k) => ({
      firstname: k.firstname,
      lastname: k.lastname,
      date_of_birth: k.date_of_birth,
      gender: k.gender,
      class: one(k.classes as { name: string } | { name: string }[] | null)?.name ?? null,
      family: one(k.families as { name: string } | { name: string }[] | null)?.name ?? null,
      external_reference: k.personal_number,
    }))
  },

  async findFamilyParentsByKidId(id: string, tenantId: string): Promise<{ id: string; firstname: string; lastname: string }[]> {
    const { data: kid, error: kidError } = await supabaseAdmin
      .from("kids")
      .select("family_id")
      .eq("id", id)
      .eq("tenant_id", tenantId)
      .maybeSingle()
    if (kidError) throw new Error(kidError.message)
    if (!kid?.family_id) return []

    const { data, error } = await supabaseAdmin
      .from("parents")
      .select("id, firstname, lastname")
      .eq("family_id", kid.family_id)
    if (error) throw new Error(error.message)
    return data ?? []
  },

  async create(payload: CreateKidsDto): Promise<Kids> {
    const { data, error } = await supabaseAdmin
      .from("kids")
      .insert([payload])
      .select(KID_COLUMNS)
      .single()
    if (error) throw new Error(error.message)
    return data
  },

  async update(id: string, tenantId: string, payload: UpdateKidsDto): Promise<Kids> {
    const { data, error } = await supabaseAdmin
      .from("kids")
      .update(payload)
      .eq("id", id)
      .eq("tenant_id", tenantId)
      .select(KID_COLUMNS)
      .single()
    if (error) throw new Error(error.message)
    return data
  },

  async delete(id: string, tenantId: string): Promise<void> {
    const { error } = await supabaseAdmin
      .from("kids")
      .delete()
      .eq("id", id)
      .eq("tenant_id", tenantId)
    if (error) throw new Error(error.message)
  },
}