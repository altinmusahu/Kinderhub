import { z } from "zod"

/**
 * Every tenant setting: one Zod schema per key, with its default. A tenant without a row for a
 * key gets the default, so a new key needs no migration or seeding — add it here.
 * Values are stored as jsonb in tenant_settings.value. Never store sensitive data here.
 */
export const TENANT_SETTINGS = {
  /** Links sent to parents (/p/<token>): how long they stay valid. */
  parent_links: {
    schema: z.object({
      ttl_hours: z.number().int().min(1).max(24 * 30),
    }).strict(),
    default: { ttl_hours: 72 },
  },
  /** Notifications: whether they are also emailed (sendEmail; a stub until email is set up). */
  notifications: {
    schema: z.object({
      email_enabled: z.boolean(),
    }).strict(),
    default: { email_enabled: false },
  },
} as const satisfies Record<string, { schema: z.ZodType; default: unknown }>

export type TenantSettingKey = keyof typeof TENANT_SETTINGS
export type TenantSettingValue<K extends TenantSettingKey> = z.infer<(typeof TENANT_SETTINGS)[K]["schema"]>
export type TenantSettingsMap = { [K in TenantSettingKey]: TenantSettingValue<K> }

export const TENANT_SETTING_KEYS = Object.keys(TENANT_SETTINGS) as TenantSettingKey[]

export const tenantSettingKeySchema = z.enum(TENANT_SETTING_KEYS as [TenantSettingKey, ...TenantSettingKey[]], {
  message: "Unknown setting",
})
