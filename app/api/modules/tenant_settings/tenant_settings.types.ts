export type { TenantSettingKey, TenantSettingValue, TenantSettingsMap } from "./tenant_settings.validation"

/** A tenant_settings row. value is validated against the key's schema before it is used. */
export type TenantSettingRow = {
  id: string
  tenant_id: string
  key: string
  value: unknown
  updated_by: string | null
  updated_at: string
}
