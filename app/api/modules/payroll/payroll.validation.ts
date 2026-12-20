import { z } from "zod"
import { isValidIban } from "@/lib/billing/reference"

export const monthSchema = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, "Choose a payroll month")
export const yearSchema = z.string().regex(/^20\d{2}$/, "Choose a payroll year")
/** Payslips exist in German, French and Italian. */
export const PAYSLIP_LANGUAGES = ["de", "fr", "it"] as const
export const languageSchema = z.enum(PAYSLIP_LANGUAGES)
export const runStatusSchema = z.enum(["draft", "approved"])
const id = z.string().uuid()
const canton = z.enum(["AG","AI","AR","BE","BL","BS","FR","GE","GL","GR","JU","LU","NE","NW","OW","SG","SH","SO","SZ","TG","TI","UR","VD","VS","ZG","ZH"])
const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,12}$/, "Enter a withholding code")
const bp = z.number().int().min(0).max(10000)
const key = (v: { canton: string; code: string }) => v.canton + "/" + v.code

export const ratesSchema = z.object({
  confirmed: z.boolean(), ahv_bp: bp, alv_bp: bp, bvg_bp: bp, nbu_bp: bp,
  child_allowance_minor: z.number().int().min(0).max(10000000),
  withholding: z.array(z.object({ canton, code, rate_bp: bp }).strict()).max(500),
}).strict().refine(r => new Set(r.withholding.map(key)).size === r.withholding.length, "Duplicate canton and code")
  .refine(r => r.ahv_bp + r.alv_bp + r.bvg_bp + r.nbu_bp + Math.max(0, ...r.withholding.map(w => w.rate_bp)) <= 10000,
    "Combined deductions cannot exceed 100%")

export const exampleRates: z.infer<typeof ratesSchema> = {
  confirmed: false, ahv_bp: 0, alv_bp: 0, bvg_bp: 0, nbu_bp: 0, child_allowance_minor: 0, withholding: [],
}

export const termsSchema = z.object({
  thirteenth_salary: z.boolean(), children_allowances: z.number().int().min(0).max(100),
  withholding_tax: z.boolean(), withholding_canton: canton.nullable(), withholding_code: code.nullable(),
}).strict().refine(t => !t.withholding_tax || !!(t.withholding_canton && t.withholding_code),
  "Enter the withholding canton and code").transform(t => t.withholding_tax ? t :
    { ...t, withholding_canton: null, withholding_code: null })

const adjustment = z.object({
  corrects_payslip_id: id, applies_to: z.enum(["gross", "net"]),
  amount_minor: z.number().int().min(-2147483647).max(2147483647).refine(n => n !== 0, "Enter a non-zero correction"),
  reason: z.string().trim().min(1).max(80),
}).strict()

export const entrySchema = z.object({
  user_id: id, hours: z.number().min(0).max(744).multipleOf(0.01).nullable(),
  adjustments: z.array(adjustment).max(6),
}).strict()
export const draftSchema = z.object({
  month: monthSchema, entries: z.array(entrySchema).min(1).max(500),
}).strict().refine(v => new Set(v.entries.map(e => e.user_id)).size === v.entries.length, "Duplicate staff member")

export const runRefSchema = z.object({ month: monthSchema, run_id: id }).strict()
export const termsInputSchema = z.object({ user_id: id, work_id: id, terms: termsSchema }).strict()
export const ratesInputSchema = z.object({ year: yearSchema, rates: ratesSchema }).strict()

const iban = z.string().transform(s => s.replace(/\s/g, "").toUpperCase())
  .refine(s => /^(CH|LI)\d{7}[A-Z0-9]{12}$/.test(s) && isValidIban(s)
    && !(Number(s.slice(4, 9)) >= 30000 && Number(s.slice(4, 9)) <= 31999),
    "Use a valid CH or LI IBAN for ordinary transfers")
export const paymentSchema = runRefSchema.extend({
  execution_date: z.string().date(), debtor: iban,
  accounts: z.array(z.object({ user_id: id, iban }).strict()).min(1).max(500),
})
