import { describe, it, expect } from "vitest"
import { nextReminderLevel } from "@/lib/billing/dunning"
import { journalCsv } from "@/lib/billing/csv"
import { qrBillData, renderInvoicePdf, type InvoicePdfInput } from "@/lib/billing/pdf"
import { qrReference, scorReference } from "@/lib/billing/reference"
import { DEFAULT_DUNNING } from "@/lib/billing/settings"

const levels = DEFAULT_DUNNING.levels // 10 / 30 / 50 days after due

describe("nextReminderLevel", () => {
  const inv = { due_date: "2027-01-31", reminder_level: 0, open_minor: 10_000 }
  it("nothing before the first level's days", () => {
    expect(nextReminderLevel(inv, levels, "2027-02-09", null)).toBeNull()
    expect(nextReminderLevel(inv, levels, "2027-02-10", null)).toBe(1)
  })
  it("one level at a time, with the gap between levels after the previous reminder", () => {
    // 60 days overdue when dunning is switched on: level 1 only.
    expect(nextReminderLevel(inv, levels, "2027-04-01", null)).toBe(1)
    const after1 = { ...inv, reminder_level: 1 }
    expect(nextReminderLevel(after1, levels, "2027-04-02", "2027-04-01")).toBeNull()
    expect(nextReminderLevel(after1, levels, "2027-04-21", "2027-04-01")).toBe(2) // 20-day gap
  })
  it("stops after level 3 and when nothing is open", () => {
    expect(nextReminderLevel({ ...inv, reminder_level: 3 }, levels, "2027-12-01", "2027-06-01")).toBeNull()
    expect(nextReminderLevel({ ...inv, open_minor: 0 }, levels, "2027-04-01", null)).toBeNull()
  })
})

describe("journalCsv", () => {
  it("writes a BOM, semicolons, decimal amounts, and neutralises formulas", () => {
    const csv = journalCsv([
      { date: "2027-03-01", document: "2027-00001", type: "invoice", description: "Invoice; March", debit_account: "1100", credit_account: "3400", amount_minor: 123_456, currency: "CHF", family: "=HYPERLINK(1)", reference: "" },
      { date: "2027-03-02", document: "2027-00001", type: "void", description: "x", debit_account: "3400", credit_account: "1100", amount_minor: -5, currency: "CHF", family: "", reference: "" },
    ])
    expect(csv.startsWith("\uFEFFdate;document;type;")).toBe(true)
    const [, first, second] = csv.split("\r\n")
    expect(first).toBe(`2027-03-01;2027-00001;invoice;"Invoice; March";1100;3400;1234.56;CHF;'=HYPERLINK(1);`)
    expect(second).toContain(";-0.05;")
  })
})

const pdfInput = (p: Partial<InvoicePdfInput> = {}): InvoicePdfInput => ({
  language: "de", currency: "CHF",
  creditor: { name: "Kita Sonnenschein GmbH", street: "Bahnhofstrasse", building_number: "12", postal_code: "8001", city: "Zürich", country: "CH" },
  account: "CH4431999123000889012",
  reference: qrReference("2027", 42),
  debtor: { name: "Anna Meier", street: "Seestrasse", building_number: "5", postal_code: "8002", city: "Zürich", country: "CH" },
  debtor_name: "Anna Meier",
  invoice_number: "2027-00042", issued_on: "2027-03-01", due_date: "2027-03-31",
  period: { start: "2027-03-01", end: "2027-03-31" },
  lines: [{ description: "Mia: care March 2027", quantity: 1, unit_price_minor: 200_000, amount_minor: 200_000 }],
  subtotal_minor: 200_000, vat: null, total_minor: 200_000, reminder: null, ...p,
})

describe("QR-bill", () => {
  it("QRR with a QR-IBAN, structured addresses, amount in francs", () => {
    const d = qrBillData(pdfInput())
    expect(d).toMatchObject({ currency: "CHF", amount: 2000, reference: "000000000000202700000000421", creditor: { account: "CH4431999123000889012", address: "Bahnhofstrasse", buildingNumber: "12", zip: "8001" } })
  })
  it("asks for the open amount on a reminder", () => {
    expect(qrBillData(pdfInput({ reminder: { level: 2, paid_minor: 50_000, open_minor: 152_000 } })).amount).toBe(1520)
  })
  it("renders a PDF (QRR + QR-IBAN, and SCOR + IBAN without debtor)", async () => {
    const a = await renderInvoicePdf(pdfInput())
    expect(a.subarray(0, 5).toString()).toBe("%PDF-")
    const b = await renderInvoicePdf(pdfInput({ account: "CH9300762011623852957", reference: scorReference("2027", 42), debtor: null, language: "fr" }))
    expect(b.subarray(0, 5).toString()).toBe("%PDF-")
  }, 20_000)
})
