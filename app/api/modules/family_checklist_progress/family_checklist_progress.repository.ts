import { supabaseAdmin } from "@/lib/supabase-admin"
import type { FamilyChecklistProgress, UpsertFamilyChecklistProgressDto } from "./family_checklist_progress.types"

// Every query is scoped by tenant_id (column added in 20261219130500_billing_checklist_tenant.sql).
export const FamilyChecklistProgressRepository = {
  async findByKidIds(tenantId: string, kidIds: string[]): Promise<FamilyChecklistProgress[]> {
    if (kidIds.length === 0) return []
    const { data, error } = await supabaseAdmin
      .from("family_checklist_progress")
      .select("id, tenant_id, kid_id, checklist_item_id, is_checked, checked_at")
      .eq("tenant_id", tenantId)
      .in("kid_id", kidIds)
    if (error) throw new Error(error.message)
    return data ?? []
  },

  /** Find-then-branch upsert on the natural key (kid_id, checklist_item_id) within the tenant. */
  async upsert(payload: UpsertFamilyChecklistProgressDto): Promise<FamilyChecklistProgress> {
    const { data: existing, error: findError } = await supabaseAdmin
      .from("family_checklist_progress")
      .select("id")
      .eq("tenant_id", payload.tenant_id)
      .eq("kid_id", payload.kid_id)
      .eq("checklist_item_id", payload.checklist_item_id)
      .maybeSingle()
    if (findError) throw new Error(findError.message)

    if (existing) {
      const { data, error } = await supabaseAdmin
        .from("family_checklist_progress")
        .update({ is_checked: payload.is_checked, checked_at: new Date().toISOString() })
        .eq("id", existing.id)
        .eq("tenant_id", payload.tenant_id)
        .select()
        .single()
      if (error) throw new Error(error.message)
      return data
    }

    const { data, error } = await supabaseAdmin
      .from("family_checklist_progress")
      .insert([{ ...payload, checked_at: new Date().toISOString() }])
      .select()
      .single()
    if (error) throw new Error(error.message)
    return data
  },
}
