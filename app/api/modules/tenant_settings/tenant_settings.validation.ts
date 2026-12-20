import { DEFAULT_PURPOSES } from "@/lib/consent"
import { catalogSchema } from "../kid_consents/kid_consents.validation"
import { z } from "zod"
import { DEFAULT_I18N, i18nSettingSchema } from "@/lib/locale-settings"
import { DEFAULT_KESB_CONTACTS, DEFAULT_LEADS, kesbContactsSettingSchema, leadsSettingSchema } from "@/lib/child-protection"
import { ratioRulesSchema } from "../ratio/ratio.validation"
import { DEFAULT_RATIO_RULES } from "@/lib/ratio-engine"
import { complianceRulesSchema } from "../staff_compliance/staff_compliance.validation"
import { DEFAULT_COMPLIANCE_RULES } from "@/lib/staff-compliance"
import { billingRulesSchema, billingSettingsSchema, dunningSettingsSchema } from "../billing/billing.settings"
import { DEFAULT_BILLING_RULES, DEFAULT_BILLING_SETTINGS, DEFAULT_DUNNING } from "@/lib/billing/settings"

/**
 * Every tenant setting: one Zod schema per key, with its default. A tenant without a row for a
 * key gets the default, so a new key needs no migration or seeding — add it here.
 * Values are stored as jsonb in tenant_settings.value. Never store sensitive data here.
 */
export const TENANT_SETTINGS = {
  "consent.purposes": { schema: catalogSchema, default: DEFAULT_PURPOSES },
  /** Links sent to parents (/p/<token>): how long they stay valid. */
  parent_links: {
    schema: z.object({
      ttl_hours: z.number().int().min(1).max(24 * 30),
    }).strict(),
    default: { ttl_hours: 72 },
  },
  /** Default language of the organisation (de / fr / it / en): UI and documents for anyone without a preference. */
  i18n: {
    schema: i18nSettingSchema,
    default: DEFAULT_I18N,
  },
  /** Notifications: whether they are also emailed (sendEmail; a stub until email is set up). */
  notifications: {
    schema: z.object({
      email_enabled: z.boolean(),
    }).strict(),
    default: { email_enabled: false },
  },
  /**
   * Enrollment priority score (lib/enrollment-priority.ts). Points for: a sibling already
   * enrolled, a partner employer, each full month on the list (up to max_waiting_months), and
   * each 10 % of desired care.
   */
  "enrollment.priority_weights": {
    schema: z.object({
      sibling_enrolled: z.number().int().min(0).max(1000),
      employer_partner: z.number().int().min(0).max(1000),
      per_month_waiting: z.number().int().min(0).max(100),
      max_waiting_months: z.number().int().min(0).max(120),
      per_10_percent_care: z.number().int().min(0).max(100),
    }).strict(),
    default: { sibling_enrolled: 30, employer_partner: 20, per_month_waiting: 2, max_waiting_months: 24, per_10_percent_care: 1 },
  },
  /**
   * Booking day units (lib/bookings.ts): how much of a week each booked day counts for.
   * care_percentage = sum of the booked days' units ÷ full_week_units × 100.
   */
  "booking.day_units": {
    schema: z.object({
      full: z.number().min(0).max(2),
      half_am: z.number().min(0).max(2),
      half_pm: z.number().min(0).max(2),
      full_week_units: z.number().min(0.5).max(7),
    }).strict(),
    default: { full: 1, half_am: 0.5, half_pm: 0.5, full_week_units: 5 },
  },
  /**
   * Staff-to-child ratio (lib/ratio-engine.ts): age bands (children per staff member and a
   * weighting factor), optional per-location bands, half-day times, staff factors per
   * qualification. The defaults are an example: each Kita sets the values of its cantonal permit.
   */
  "ratio.rules": {
    schema: ratioRulesSchema,
    default: DEFAULT_RATIO_RULES,
  },
  /**
   * Staff checks (lib/staff-compliance.ts): mandatory check types for everyone and per role,
   * renewal interval per type, the "expiring" window and the new-hire report window. Rules only,
   * never anyone's checks.
   */
  "compliance.rules": {
    schema: complianceRulesSchema,
    default: DEFAULT_COMPLIANCE_RULES,
  },
  /**
   * Invoicing (lib/billing/settings.ts): creditor (null = from tenant_legal_info), IBAN / QR-IBAN,
   * number format, payment terms, VAT (off), invoice language, currency (null = the CHF row),
   * accounting accounts for the CSV export. The Kita's own account data, no personal data.
   */
  billing: {
    schema: billingSettingsSchema,
    default: DEFAULT_BILLING_SETTINGS,
  },
  /** Monthly run: sibling discount, absence credit, meals. */
  "billing.rules": {
    schema: billingRulesSchema,
    default: DEFAULT_BILLING_RULES,
  },
  /** Reminders (levels 1–3): days after due, fee, email subject and text. Off by default. */
  "billing.dunning": {
    schema: dunningSettingsSchema,
    default: DEFAULT_DUNNING,
  },
  /**
   * Child protection: the users who, besides the Owner, may read and work on concerns
   * (lib/permissions/child-protection.ts). Only the Owner may change it. User ids only.
   */
  "child_protection.leads": {
    schema: leadsSettingSchema,
    default: DEFAULT_LEADS,
  },
  /** Child protection: the KESB to contact, one per location (authority, address, phone, email). */
  "child_protection.kesb_contacts": {
    schema: kesbContactsSettingSchema,
    default: DEFAULT_KESB_CONTACTS,
  },
} as const satisfies Record<string, { schema: z.ZodType; default: unknown }>

export type TenantSettingKey = keyof typeof TENANT_SETTINGS
export type TenantSettingValue<K extends TenantSettingKey> = z.infer<(typeof TENANT_SETTINGS)[K]["schema"]>
export type TenantSettingsMap = { [K in TenantSettingKey]: TenantSettingValue<K> }

export const TENANT_SETTING_KEYS = Object.keys(TENANT_SETTINGS) as TenantSettingKey[]

export const tenantSettingKeySchema = z.enum(TENANT_SETTING_KEYS as [TenantSettingKey, ...TenantSettingKey[]], {
  message: "Unknown setting",
})
