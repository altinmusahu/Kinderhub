import { describe, expect, it } from "vitest"
import { XMLParser } from "fast-xml-parser"
import { annualCsv, pain001 } from "@/lib/payroll/exports"
import { renderPayslip } from "@/lib/payroll/pdf"
import { paymentSchema } from "@/app/api/modules/payroll/payroll.validation"
import { currency, payment, run, slip, user } from "./fixtures"

describe("payroll exports", () => {
  it.each(["de","fr","it"] as const)("renders a single-page %s PDF from the snapshot", async lang => {
    const data = (await renderPayslip(slip, lang)).toString("latin1")
    expect(data.startsWith("%PDF-")).toBe(true)
    expect(data).toContain("/Count 1")
    expect(data).toContain("%%EOF")
  })
  it("keeps employee text escaped, the batch total exact and references stable", () => {
    const xml = pain001(run, payment)
    const result = new XMLParser({ parseTagValue: false }).parse(xml).Document.CstmrCdtTrfInitn
    expect(result.GrpHdr.CtrlSum).toBe("2850.00")
    expect(result.PmtInf.PmtTpInf.CtgyPurp.Cd).toBe("SALA")
    expect(result.PmtInf.CdtTrfTxInf.Cdtr.Nm).toBe("Anna Müller & Co")
    expect(result.PmtInf.Dbtr.Nm).toBe("Kita <Example>")
    expect(result.PmtInf.CdtTrfTxInf.Amt.InstdAmt).toBe("2850.00")
    expect(result.PmtInf.CdtTrfTxInf.PmtId.EndToEndId).toBe(slip.id.replaceAll("-", ""))
    expect(result.PmtInf.DbtrAgt.FinInstnId.ClrSysMmbId.MmbId).toBe("00762")
  })
  it("fails on draft runs, invalid or QR IBANs, missing or duplicate accounts", () => {
    expect(() => pain001({ ...run, status: "draft" }, payment)).toThrow()
    expect(() => pain001(run, { ...payment, accounts: [] })).toThrow()
    expect(() => pain001(run, { ...payment, accounts: payment.accounts.concat(payment.accounts) })).toThrow()
    for (const debtor of ["CH4431999123000889012","CH9300762011623852958","invalid"])
      expect(paymentSchema.safeParse({ ...payment, debtor }).success).toBe(false)
  })
  it("exports numeric deductions and protects spreadsheet cells from formulas", () => {
    const csv = annualCsv("2026", [{ user_id: user, currency_id: currency, months_paid: 1, gross_minor: 300000,
      net_minor: 285000, components: slip.lines }], new Map([[user, "=SUM(A1)"]]), new Map([[currency, "CHF"]]))
    expect(csv).toContain("'=SUM(A1)")
    expect(csv).toContain(",-150.00,")
    expect(csv).toContain(",3000.00,2850.00\r\n")
    expect(csv).not.toContain("Kita")
  })
})
