import { z } from "zod"
import { LINE_TYPES, TARIFF_UNITS } from "@/lib/billing/run"
import { PAYER_TYPES, PAYMENT_METHODS } from "./billing.types"

const uuid = z.string().uuid()
const date = z.string().date("Use a valid date")
const minor = z.number().int("Amounts are in Rappen (whole numbers)").min(-100_000_000).max(100_000_000)

export const lineInputSchema = z.object({
  description: z.string().trim().min(1, "Describe the line").max(300),
  quantity: z.number().gt(-10_000).lt(10_000).refine((q) => q !== 0, "Quantity can't be 0")
    .refine((q) => Math.abs(q * 10_000 - Math.round(q * 10_000)) < 1e-6, "At most 4 decimals"),
  unit_price_minor: minor,
  line_type: z.enum(LINE_TYPES, { message: "Unknown line type" }),
  kid_id: uuid.nullish().transform((v) => v ?? null),
}).strict()

const periodRefine = (v: { period_start?: string | null; period_end?: string | null }) =>
  !v.period_start || !v.period_end || v.period_end >= v.period_start

export const createInvoiceSchema = z.object({
  payer_type: z.enum(PAYER_TYPES).default("family"),
  family_id: uuid.nullish().transform((v) => v ?? null),
  /** subsidy_program: the programme (subsidy_programs.id). */
  payer_id: uuid.nullish().transform((v) => v ?? null),
  period_start: date.nullish().transform((v) => v ?? null),
  period_end: date.nullish().transform((v) => v ?? null),
  due_date: date.nullish().transform((v) => v ?? null),
  lines: z.array(lineInputSchema).min(1, "Add at least one line").max(100),
}).strict()
  .refine((v) => v.payer_type !== "family" || v.family_id, { message: "Choose the family", path: ["family_id"] })
  .refine((v) => v.payer_type !== "subsidy_program" || !v.family_id, { message: "A subsidy invoice has no family", path: ["family_id"] })
  .refine((v) => v.payer_type !== "subsidy_program" || v.payer_id, { message: "Choose the programme", path: ["payer_id"] })
  .refine(periodRefine, { message: "The period ends before it starts", path: ["period_end"] })
export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>

export const updateDraftSchema = z.object({
  period_start: date.nullish(),
  period_end: date.nullish(),
  due_date: date.nullish(),
  lines: z.array(lineInputSchema).min(1).max(100).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, "Nothing to update")

export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use YYYY-MM")
export const runPreviewSchema = z.object({ month: monthSchema }).strict()
export const runConfirmSchema = z.object({ month: monthSchema, family_ids: z.array(uuid).min(1).max(1000) }).strict()
export const issueBatchSchema = z.object({ ids: z.array(uuid).min(1).max(25) }).strict()

export const manualPaymentSchema = z.object({
  billing_id: uuid.nullish().transform((v) => v ?? null),
  family_id: uuid.nullish().transform((v) => v ?? null),
  amount_minor: z.number().int().min(1, "Enter an amount").max(100_000_000),
  paid_at: date,
  method: z.enum(PAYMENT_METHODS),
  bank_reference: z.string().trim().max(40).nullish().transform((v) => v || null),
}).strict().refine((v) => v.billing_id || v.family_id, { message: "Choose an invoice or a family", path: ["billing_id"] })

export const matchPaymentSchema = z.object({
  billing_id: uuid.nullable(),
  family_id: uuid.nullable().optional(),
}).strict()

const ageBandSchema = z.object({
  min_months: z.number().int().min(0).max(216),
  max_months: z.number().int().min(0).max(216).nullable(),
}).strict().refine((b) => b.max_months === null || b.max_months >= b.min_months, "The age band ends before it starts")

const incomeBandsSchema = z.array(z.object({
  label: z.string().trim().min(1).max(60),
  max_income_minor: z.number().int().min(0).nullable(),
  price_minor: z.number().int().min(0).max(100_000_000),
}).strict()).max(20)

export const tariffSchema = z.object({
  name: z.string().trim().min(1, "Name the tariff").max(80),
  unit: z.enum(TARIFF_UNITS),
  price_minor: z.number().int().min(0).max(100_000_000),
  currency_id: uuid.nullish().transform((v) => v ?? null),
  valid_from: date,
  valid_until: date.nullish().transform((v) => v ?? null),
  location_id: uuid.nullish().transform((v) => v ?? null),
  age_band: ageBandSchema.nullish().transform((v) => v ?? null),
  income_bands: incomeBandsSchema.nullish().transform((v) => (v && v.length ? v : null)),
}).strict().refine((t) => !t.valid_until || t.valid_until >= t.valid_from, { message: "Valid until is before valid from", path: ["valid_until"] })
export type TariffInput = z.infer<typeof tariffSchema>

export const exportQuerySchema = z.object({ from: date, to: date }).refine((q) => q.to >= q.from, "The end is before the start")

export const invoiceListQuerySchema = z.object({
  status: z.string().optional(),
  family_id: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(300),
})
