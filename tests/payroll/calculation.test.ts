import { describe, expect, it } from "vitest"
import { calculateSlip, previousMonth } from "@/lib/payroll/calculate"
import { draftSchema, exampleRates, ratesSchema, termsSchema } from "@/app/api/modules/payroll/payroll.validation"
import { basis, currency, entry, month, rates, staff, terms, slip, slip_id } from "./fixtures"

describe("monthly pay", () => {
  it("uses the contracted amount once, including part time", () => {
    expect(slip).toMatchObject({ gross_minor: 300000, net_minor: 285000 })
    expect(slip.lines.reduce((n,l) => n + l.amount_minor, 0)).toBe(slip.net_minor)
  })
  it("requires reviewed rates and a matching tax table", () => {
    expect(() => calculateSlip(month, "Kita", staff, basis, entry, exampleRates)).toThrow(/Confirm/)
    const taxed = { ...staff, terms: { ...terms, withholding_tax: true, withholding_code: "A0", withholding_canton: "ZH" as const } }
    expect(() => calculateSlip(month, "Kita", taxed, basis, entry, rates)).toThrow(/withholding/)
    const s = calculateSlip(month, "Kita", taxed, basis, entry, { ...rates, withholding: [{ canton: "ZH", code: "A0", rate_bp: 250 }] })
    expect(s.net_minor).toBe(277500)
  })
  it("adds monthly supplements and child allowances before deductions", () => {
    const s = calculateSlip(month, "Kita", { ...staff, terms: { ...terms, thirteenth_salary: true, children_allowances: 2 } }, basis, entry, rates)
    expect(s.gross_minor).toBe(345000)
    expect(s.net_minor).toBe(327750)
  })
  it("splits an annual 13th salary without increasing the annual amount", () => {
    const s = calculateSlip(month, "Kita", { ...staff, salary: { ...staff.salary!, pay_period: "yearly" }, terms: { ...terms, thirteenth_salary: true } },
      { ...basis, pay_period: "yearly" }, entry, rates)
    expect(s.gross_minor).toBe(300000)
    expect(s.lines.map(l => l.amount_minor)).toEqual([276923,23077,-15000])
  })
  it("requires explicit paid hours and uses the salary basis result in minor units", () => {
    const h = { ...staff, salary: { ...staff.salary!, pay_period: "hourly" as const } }
    const b = { ...basis, pay_period: "hourly" as const, base_minor: 20010 }
    expect(() => calculateSlip(month, "Kita", h, b, entry, rates)).toThrow(/hours/)
    const s = calculateSlip(month, "Kita", h, b, { ...entry, hours: 8.5 }, rates)
    expect(s.net_minor).toBe(19009)
    expect(s.lines[0].snapshot?.hours).toBe(8.5)
  })
  it("applies separately signed gross and net corrections for a prior slip", () => {
    const previous = { id: slip_id, currency_id: currency }
    const adj = { corrects_payslip_id: slip_id, applies_to: "gross" as const, reason: "Correction", amount_minor: -10000 }
    const e = { ...entry, adjustments: [adj, { ...adj, applies_to: "net" as const, amount_minor: 500 }] }
    const s = calculateSlip(month, "Kita", { ...staff, previous }, basis, e, rates)
    expect(s).toMatchObject({ gross_minor: 290000, net_minor: 276000 })
    expect(() => calculateSlip(month, "Kita", staff, basis, e, rates)).toThrow(/previous/)
    expect(previousMonth("2027-01")).toBe("2026-12")
  })
  it("allows a final net refund for a former employee without adding another salary", () => {
    const former = { ...staff, previous: { id: slip_id, currency_id: currency }, salary: null, terms: null }
    const s = calculateSlip(month, "Kita", former, null, { ...entry, adjustments: [
      { corrects_payslip_id: slip_id, applies_to: "net", reason: "Refund", amount_minor: 1234 },
    ] }, rates)
    expect(s).toMatchObject({ gross_minor: 0, net_minor: 1234 })
  })
  it("rejects invalid inputs, duplicate staff, surplus client amounts and duplicate tax rows", () => {
    expect(draftSchema.safeParse({ month, entries: [entry,entry] }).success).toBe(false)
    expect(draftSchema.safeParse({ month, entries: [{ ...entry, net_minor: 100 }] }).success).toBe(false)
    expect(draftSchema.safeParse({ month, entries: [{ ...entry, hours: -1 }] }).success).toBe(false)
    expect(termsSchema.safeParse({ ...terms, withholding_tax: true }).success).toBe(false)
    const w = { canton: "ZH", code: "A0", rate_bp: 1 }
    expect(ratesSchema.safeParse({ ...rates, withholding: [w,w] }).success).toBe(false)
  })
})
