import type { Basis, Entry, Rates, Run, Slip, Staff, Terms } from "@/app/api/modules/payroll/payroll.types"
import { exampleRates, paymentSchema } from "@/app/api/modules/payroll/payroll.validation"
import { calculateSlip } from "@/lib/payroll/calculate"

export const tenant = "11111111-1111-4111-8111-111111111111"
export const user = "22222222-2222-4222-8222-222222222222"
export const actor = "33333333-3333-4333-8333-333333333333"
export const work = "44444444-4444-4444-8444-444444444444"
export const currency = "55555555-5555-4555-8555-555555555555"
export const run_id = "66666666-6666-4666-8666-666666666666"
export const slip_id = "77777777-7777-4777-8777-777777777777"
export const month = "2026-03"
export const ref = { month, run_id }
export const rates: Rates = { ...exampleRates, confirmed: true, ahv_bp: 500, child_allowance_minor: 10000 }
export const terms: Terms = { thirteenth_salary: false, withholding_tax: false, withholding_canton: null, withholding_code: null, children_allowances: 0 }
export const staff: Staff = { user_id: user, active: true, currency: "CHF", name: "Anna Müller & Co", work_id: work, terms, employment_percentage: 50,
  start_date: "2020-01-01", end_date: null, previous: null,
  salary: { id: "salary", currency_id: currency, pay_period: "monthly", salary: 3000, date: "2026-01-01" } }
export const basis: Basis = { salary_id: "salary", currency_id: currency, pay_period: "monthly", base_minor: 300000 }
export const entry: Entry = { user_id: user, hours: null, adjustments: [] }
export const slip: Slip = { ...calculateSlip(month, "Kita <Example>", staff, basis, entry, rates), id: slip_id, pdf_document_id: null }
export const run: Run = { ...ref, slips: [slip], status: "approved", approved_at: "2026-03-26T00:00:00Z", rates_snapshot: rates }
export const payment = paymentSchema.parse({ ...ref, execution_date: "2099-12-20", debtor: "CH93 0076 2011 6238 5295 7",
  accounts: [{ user_id: user, iban: "CH6600762011623852958" }] })
