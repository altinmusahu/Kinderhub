import { TenantSettingsRepository } from "./tenant_settings.repository"
import {
  TENANT_SETTINGS, TENANT_SETTING_KEYS, tenantSettingKeySchema,
  type TenantSettingKey, type TenantSettingValue, type TenantSettingsMap,
} from "./tenant_settings.validation"

function defaultFor<K extends TenantSettingKey>(key: K): TenantSettingValue<K> {
  return structuredClone(TENANT_SETTINGS[key].default) as TenantSettingValue<K>
}

/** A stored value that no longer matches its schema (e.g. after a schema change) reads as the default. */
function parseOrDefault<K extends TenantSettingKey>(key: K, value: unknown): TenantSettingValue<K> {
  const parsed = TENANT_SETTINGS[key].schema.safeParse(value)
  return parsed.success ? (parsed.data as TenantSettingValue<K>) : defaultFor(key)
}

/**
 * Typed access to tenant_settings. Reads never fail for a missing row: they return the default
 * from code. Callers check permission ("settings" resource) before set().
 */
export const TenantSettingsService = {
  async get<K extends TenantSettingKey>(tenantId: string, key: K): Promise<TenantSettingValue<K>> {
    tenantSettingKeySchema.parse(key)
    const row = await TenantSettingsRepository.findOne(tenantId, key)
    return row ? parseOrDefault(key, row.value) : defaultFor(key)
  },

  /** Every setting for a tenant, defaults filled in. Rows for unknown keys are ignored. */
  async getAll(tenantId: string): Promise<TenantSettingsMap> {
    const rows = await TenantSettingsRepository.findAll(tenantId)
    const byKey = new Map(rows.map((r) => [r.key, r.value]))
    return Object.fromEntries(
      TENANT_SETTING_KEYS.map((k) => [k, byKey.has(k) ? parseOrDefault(k, byKey.get(k)) : defaultFor(k)]),
    ) as TenantSettingsMap
  },

  /** Validates against the key's schema (throws ZodError) and stores the whole value. */
  async set<K extends TenantSettingKey>(
    tenantId: string, key: K, value: TenantSettingValue<K>, updatedBy: string | null,
  ): Promise<TenantSettingValue<K>> {
    tenantSettingKeySchema.parse(key)
    // A revision must preserve historical wording and check the version the editor saw.
    if (key === "consent.purposes") throw new Error("Use ConsentService.revise to publish consent wording.")
    const parsed = TENANT_SETTINGS[key].schema.parse(value) as TenantSettingValue<K>
    await TenantSettingsRepository.upsert({ tenant_id: tenantId, key, value: parsed, updated_by: updatedBy })
    return parsed
  },
}
