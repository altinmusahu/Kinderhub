import { supabaseAdmin } from "@/lib/supabase-admin"
import type { TenantSettingRow } from "./tenant_settings.types"

const COLUMNS = "id, tenant_id, key, value, updated_by, updated_at"

export const TenantSettingsRepository = {
  async findOne(tenantId: string, key: string): Promise<TenantSettingRow | null> {
    const { data, error } = await supabaseAdmin
      .from("tenant_settings")
      .select(COLUMNS)
      .eq("tenant_id", tenantId)
      .eq("key", key)
      .maybeSingle()
    if (error) throw new Error(error.message)
    return (data as TenantSettingRow | null) ?? null
  },

  async findAll(tenantId: string): Promise<TenantSettingRow[]> {
    const { data, error } = await supabaseAdmin
      .from("tenant_settings")
      .select(COLUMNS)
      .eq("tenant_id", tenantId)
    if (error) throw new Error(error.message)
    return (data ?? []) as TenantSettingRow[]
  },

  async upsert(row: { tenant_id: string; key: string; value: unknown; updated_by: string | null }): Promise<TenantSettingRow> {
    const { data, error } = await supabaseAdmin
      .from("tenant_settings")
      .upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: "tenant_id,key" })
      .select(COLUMNS)
      .single()
    if (error) throw new Error(error.message)
    return data as TenantSettingRow
  },
}
