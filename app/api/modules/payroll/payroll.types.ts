import type { z } from "zod"
import type { PayPeriod } from "@/lib/pay-period"
import type { draftSchema, entrySchema, languageSchema, paymentSchema, ratesSchema, runRefSchema, termsSchema } from "./payroll.validation"

export type Rates = z.infer<typeof ratesSchema>
export type Terms = z.infer<typeof termsSchema>
export type Entry = z.infer<typeof entrySchema>
export type Draft = z.infer<typeof draftSchema>
export type Payment = z.infer<typeof paymentSchema>
export type RunRef = z.infer<typeof runRefSchema>
export type Language = z.infer<typeof languageSchema>
export type Staff = {
  user_id: string; name: string; active: boolean; currency: string | null; work_id: string | null; terms: Terms | null
  start_date: string | null; end_date: string | null; employment_percentage: number | null
  salary: { id: string; date: string; pay_period: PayPeriod; salary: number; currency_id: string } | null
  previous: { id: string; currency_id: string } | null
}
export type Basis = { salary_id: string; currency_id: string; pay_period: PayPeriod; base_minor: number }
export type Component = "base" | "thirteenth" | "children" | "ahv" | "alv" | "bvg" | "nbu" | "withholding" | "correction"
export type Line = {
  kind: "earning" | "deduction" | "adjustment"; code: Component; amount_minor: number
  rate_bp?: number; detail?: string; applies_to?: "net" | "gross"; corrects_payslip_id?: string; reason?: string
  snapshot?: { employee: string; employer: string; month: string; hours: number | null; salary_id: string | null; pay_period: PayPeriod | null }
}
export type Slip = { id: string; user_id: string; currency_id: string; lines: Line[]; gross_minor: number; net_minor: number; pdf_document_id: string | null }
export type Run = RunRef & { status: "draft" | "approved"; rates_snapshot: Rates; approved_at: string | null; slips: Slip[] }
export type Workspace = { month: string; rates: Rates; staff: Staff[]; run: Run | null; employer: string }
export type PersonalSlip = Pick<Slip, "id" | "gross_minor" | "net_minor"> & { month: string }
export type AnnualRow = {
  user_id: string; currency_id: string; months_paid: number; gross_minor: number; net_minor: number
  components: Pick<Line, "kind" | "code" | "amount_minor" | "applies_to">[]
}

export class PayrollError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}
