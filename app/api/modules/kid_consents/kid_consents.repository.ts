import { supabaseAdmin } from "@/lib/supabase-admin"
import type { Purpose } from "@/lib/consent"
import type { TenantSettingRow } from "../tenant_settings/tenant_settings.types"
import { ConsentConflict, type KidConsent } from "./kid_consents.types"

function check(error: { code?: string; message: string } | null) {
  if (!error) return
  if (error.code === "P1001") throw new ConsentConflict()
  if (error.code === "P1002") throw new ConsentConflict("This guardian is no longer eligible.")
  if (error.code === "P1003") throw new ConsentConflict("Select a consent form for this child.")
  throw new Error(error.message)
}

export const ConsentRepository = {
  async revise(row: TenantSettingRow, catalog: Purpose[], userId: string) {
    const { data, error } = await supabaseAdmin.from("tenant_settings")
      .update({ value: catalog, updated_by: userId, updated_at: new Date().toISOString() })
      .eq("tenant_id", row.tenant_id).eq("id", row.id).eq("key", "consent.purposes")
      .eq("updated_at", row.updated_at).select("id").maybeSingle()
    check(error)
    if (!data) throw new ConsentConflict()
    return data.id as string
  },

  async child(tenantId: string, kidId: string) {
    const { data, error } = await supabaseAdmin.from("kids").select("id, firstname, lastname, family_id")
      .eq("tenant_id", tenantId).eq("id", kidId).maybeSingle()
    check(error)
    return data
  },

  async roster(tenantId: string, classId: string) {
    const { data, error } = await supabaseAdmin.from("kids").select("id, firstname, lastname, family_id")
      .eq("tenant_id", tenantId).eq("class_id", classId).order("firstname").order("lastname")
    check(error)
    return data ?? []
  },

  async decisions(tenantId: string, kidIds: string[], history = false): Promise<KidConsent[]> {
    if (!kidIds.length) return []
    const rows: KidConsent[] = []
    // Page past PostgREST's result limit. A class can have eight decisions per child.
    for (;;) {
      const { data, error } = await supabaseAdmin.from(history ? "kid_consents" : "current_kid_consents")
        .select("id, kid_id, purpose_key, purpose_version, status, language, given_by_parent_id, method, created_at, document_id")
        .eq("tenant_id", tenantId).in("kid_id", kidIds)
        .order("created_at", { ascending: false }).order("sequence_no", { ascending: false })
        .range(rows.length, rows.length + 499)
      check(error)
      rows.push(...(data ?? []) as KidConsent[])
      if (!data || data.length < 500) return rows
    }
  },

  async paper(tenantId: string, rows: Omit<KidConsent, "id" | "created_at">[]) {
    const { error } = await supabaseAdmin.from("kid_consents").insert(rows.map(r => ({ ...r, tenant_id: tenantId })))
    check(error)
  },

  async submit(args: Record<string, unknown>) {
    const { data, error } = await supabaseAdmin.rpc("record_parent_consents", args)
    check(error)
    return data === true
  },

  async contacts(tenantId: string, parentIds: string[]) {
    if (!parentIds.length) return []
    const { data, error } = await supabaseAdmin.from("parents")
      .select("id, family_id, firstname, lastname, email, phone_number, is_active, has_legal_custody")
      .eq("tenant_id", tenantId).in("id", parentIds)
    check(error)
    return data ?? []
  },
}
