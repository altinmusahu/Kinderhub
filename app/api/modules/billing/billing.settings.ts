import { z } from "zod"
import { validateNumbering } from "@/lib/billing/numbering"
import { isQrIban, isValidIban } from "@/lib/billing/reference"
import {
  INVOICE_LANGUAGES, type BillingRules, type BillingSettings, type DunningSettings,
} from "@/lib/billing/settings"

const text = (max: number) => z.string().trim().min(1).max(max)
const account = z.string().trim().regex(/^[A-Za-z0-9.\-]{1,12}$/, "Use the account number, e.g. 1100")
const iban = z.string().transform((s) => s.replace(/\s+/g, "").toUpperCase())

export const creditorSchema = z.object({
  name: text(70),
  street: text(70),
  building_number: z.string().trim().max(16).nullable().transform((v) => v || null),
  postal_code: text(16),
  city: text(35),
  country: z.string().trim().length(2).transform((v) => v.toUpperCase()),
}).strict()

export const billingSettingsSchema = z.object({
  creditor: creditorSchema.nullable(),
  iban: iban.nullable().refine((v) => v === null || (isValidIban(v) && !isQrIban(v)), "Enter a valid (non-QR) IBAN"),
  qr_iban: iban.nullable().refine((v) => v === null || (isValidIban(v) && isQrIban(v)), "Enter a valid QR-IBAN (IID 30000–31999)"),
  numbering: z.object({ format: z.string().trim(), reset: z.enum(["yearly", "never"]) }).strict()
    .superRefine((n, ctx) => { const e = validateNumbering(n); if (e) ctx.addIssue({ code: "custom", message: e }) }),
  payment_terms_days: z.number().int().min(0).max(120),
  vat: z.object({
    enabled: z.boolean(),
    rate_percent: z.number().min(0).max(30),
    number: z.string().trim().max(30).nullable().transform((v) => v || null),
  }).strict(),
  language: z.enum(INVOICE_LANGUAGES),
  currency_id: z.string().uuid().nullable(),
  accounting: z.object({
    receivables_account: account, revenue_account: account, bank_account: account, vat_account: account, fees_account: account,
  }).strict(),
}).strict() satisfies z.ZodType<BillingSettings>

const percent = z.number().min(0).max(100)
export const billingRulesSchema = z.object({
  sibling_discount: z.object({ enabled: z.boolean(), second_child_percent: percent, third_plus_percent: percent }).strict(),
  absence: z.object({ enabled: z.boolean(), min_consecutive_days: z.number().int().min(1).max(60), credit_percent: percent }).strict(),
  meals: z.object({
    price_per_day_minor: z.number().int().min(0).max(100_000),
    on: z.array(z.enum(["full", "half_am", "half_pm"])).max(3).transform((v) => [...new Set(v)]),
  }).strict(),
}).strict() satisfies z.ZodType<BillingRules>

const level = z.object({
  days_after_due: z.number().int().min(1).max(365),
  fee_minor: z.number().int().min(0).max(100_000),
  subject: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(4000),
}).strict()

export const dunningSettingsSchema = z.object({
  enabled: z.boolean(),
  levels: z.tuple([level, level, level]),
}).strict().refine(
  (d) => d.levels[0].days_after_due < d.levels[1].days_after_due && d.levels[1].days_after_due < d.levels[2].days_after_due,
  "Each reminder level must come later than the previous one",
) satisfies z.ZodType<DunningSettings>
