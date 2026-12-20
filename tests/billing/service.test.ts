import { describe, it, expect, vi, beforeEach, afterAll } from "vitest"

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }))

import { BillingRepository } from "@/app/api/modules/billing/billing.repository"
import { BillingService, BillingConflictError, BillingSetupError, applyPayments } from "@/app/api/modules/billing/billing.service"
import { BillingPaymentsService } from "@/app/api/modules/billing/billing-payments.service"
import { BillingDunningService } from "@/app/api/modules/billing/billing-dunning.service"
import type { Invoice, InvoiceLine, Payment } from "@/app/api/modules/billing/billing.types"
import { TenantSettingsRepository } from "@/app/api/modules/tenant_settings/tenant_settings.repository"
import { NotificationsService } from "@/app/api/modules/notifications/notifications.service"
import { DEFAULT_BILLING_SETTINGS, DEFAULT_DUNNING } from "@/lib/billing/settings"
import { qrReference } from "@/lib/billing/reference"
import { setEmailSender } from "@/lib/email"

const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const ME = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const FAM = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
const CHF = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
const I1 = "11111111-1111-4111-8111-111111111111"
const I2 = "22222222-2222-4222-8222-222222222222"
const viewer = { tenantId: T, userId: ME }
const NOW = new Date("2027-03-01T09:00:00Z")

let invoices: Invoice[]
let lines: InvoiceLine[]
let payments: Payment[]
let settings: Record<string, unknown>
let seq: number
let emails: { to: string; subject: string }[]

const inv = (p: Partial<Invoice>): Invoice => ({
  id: I1, tenant_id: T, invoice_number: null, family_id: FAM, amount: null, due_date: null, status: "draft", currency_id: CHF,
  period_start: "2027-03-01", period_end: "2027-03-31", issued_at: null, subtotal_minor: 200_000, total_minor: 200_000, paid_minor: 0,
  qr_reference: null, pdf_document_id: null, reminder_level: 0, last_reminder_at: null, payer_type: "family", payer_id: null,
  updated_at: "2027-02-20T00:00:00Z", invoice_seq: null, invoice_seq_scope: null, ...p,
})
const line = (billingId: string, amount = 200_000): InvoiceLine => ({
  id: `l${lines.length + 1}`, tenant_id: T, billing_id: billingId, kid_id: null, booking_id: null, description: "Care", quantity: 1,
  unit_price_minor: amount, amount_minor: amount, line_type: "tuition", position: 0, kid_subsidy_id: null, source_billing_id: null, created_at: "x",
} as InvoiceLine)

beforeEach(() => {
  vi.restoreAllMocks()
  invoices = []
  lines = []
  payments = []
  seq = 0
  emails = []
  settings = { billing: { ...DEFAULT_BILLING_SETTINGS, qr_iban: "CH4431999123000889012" } }
  setEmailSender({ send: async (m) => { emails.push({ to: m.to, subject: m.subject }); return { sent: true, id: "e1" } } })
  vi.spyOn(TenantSettingsRepository, "findOne").mockImplementation(async (_t, key) => (key in settings ? ({ value: settings[key] } as never) : null))
  vi.spyOn(BillingRepository, "currencies").mockResolvedValue([{ id: CHF, currency: "CHF" }])
  vi.spyOn(BillingRepository, "legalInfo").mockResolvedValue({ legal_entity_name: "Kita Sonnenschein GmbH", street: "Bahnhofstrasse 12", postal_code: "8001", city: "Zürich", country: "Switzerland" })
  vi.spyOn(BillingRepository, "tenantName").mockResolvedValue("Sonnenschein")
  vi.spyOn(BillingRepository, "tenantIds").mockResolvedValue([T])
  vi.spyOn(BillingRepository, "billingRoles").mockResolvedValue(["role-admin"])
  vi.spyOn(BillingRepository, "families").mockResolvedValue([{ id: FAM, name: "Meier", plan: "Full-time", status: "Active" }])
  vi.spyOn(BillingRepository, "parents").mockResolvedValue([{ family_id: FAM, firstname: "Anna", lastname: "Meier", email: "anna@example.ch", address: "Seestrasse 5, 8002 Zürich", created_at: "x" }])
  vi.spyOn(BillingRepository, "invoice").mockImplementation(async (_t, id) => invoices.find((i) => i.id === id) ?? null)
  vi.spyOn(BillingRepository, "invoices").mockImplementation(async (_t, f = {}) =>
    invoices.filter((i) => (!f.statuses || f.statuses.includes(i.status)) && (!f.ids || f.ids.includes(i.id)) && (!f.familyId || i.family_id === f.familyId)))
  vi.spyOn(BillingRepository, "lines").mockImplementation(async (_t, ids) => lines.filter((l) => ids.includes(l.billing_id)))
  vi.spyOn(BillingRepository, "addLine").mockImplementation(async (_t, billingId, l) => { lines.push({ ...line(billingId, l.amount_minor), line_type: l.line_type }) })
  vi.spyOn(BillingRepository, "updateInvoice").mockImplementation(async (_t, id, patch, onlyIf) => {
    const i = invoices.findIndex((x) => x.id === id)
    if (i < 0) return null
    if (onlyIf?.status && !onlyIf.status.includes(invoices[i].status)) return null
    if (onlyIf?.reminder_level !== undefined && invoices[i].reminder_level !== onlyIf.reminder_level) return null
    invoices[i] = { ...invoices[i], ...patch }
    return invoices[i]
  })
  vi.spyOn(BillingRepository, "deleteDraft").mockImplementation(async (_t, id) => {
    const i = invoices.findIndex((x) => x.id === id && x.status === "draft")
    if (i < 0) return false
    invoices.splice(i, 1)
    return true
  })
  // The issue_invoice RPC: next number in the scope, drafts only.
  vi.spyOn(BillingRepository, "issue").mockImplementation(async ({ id, scope, prefix, suffix, pad, issuedAt }) => {
    const i = invoices.findIndex((x) => x.id === id)
    if (i < 0) return { code: "NOT_FOUND" } as never
    if (invoices[i].status !== "draft") return { code: "NOT_DRAFT" } as never
    seq += 1
    const number = `${prefix}${String(seq).padStart(pad, "0")}${suffix}`
    invoices[i] = { ...invoices[i], status: "issued", invoice_seq: seq, invoice_seq_scope: scope, invoice_number: number, issued_at: issuedAt }
    return { code: "ISSUED", seq, number }
  })
  vi.spyOn(BillingRepository, "linesBySource").mockImplementation(async (_t, ids) => lines.filter((l) => l.source_billing_id && ids.includes(l.source_billing_id)))
  vi.spyOn(BillingRepository, "deleteLines").mockImplementation(async (_t, ids) => { lines = lines.filter((l) => !ids.includes(l.id)) })
  vi.spyOn(BillingRepository, "storePdf").mockResolvedValue("doc1")
  vi.spyOn(BillingRepository, "documentPath").mockResolvedValue(null)
  vi.spyOn(BillingRepository, "payments").mockImplementation(async (_t, f = {}) =>
    payments.filter((p) => (!f.billingIds || (p.billing_id && f.billingIds.includes(p.billing_id))) && (!f.unmatched || (!p.billing_id && !p.family_id))))
  vi.spyOn(BillingRepository, "payment").mockImplementation(async (_t, id) => payments.find((p) => p.id === id) ?? null)
  vi.spyOn(BillingRepository, "existingImportKeys").mockImplementation(async (_t, keys) => new Set(payments.map((p) => p.import_key).filter((k): k is string => !!k && keys.includes(k))))
  vi.spyOn(BillingRepository, "invoicesByReference").mockImplementation(async (_t, refs) => new Map(invoices.filter((i) => i.qr_reference && refs.includes(i.qr_reference)).map((i) => [i.qr_reference!, i])))
  vi.spyOn(BillingRepository, "insertPayment").mockImplementation(async (row) => {
    if (row.import_key && payments.some((p) => p.import_key === row.import_key)) return null
    const p = { ...row, id: `p${payments.length + 1}`, created_at: "x" } as Payment
    payments.push(p)
    return p
  })
  vi.spyOn(BillingRepository, "updatePayment").mockImplementation(async (_t, id, patch) => {
    const i = payments.findIndex((p) => p.id === id)
    payments[i] = { ...payments[i], ...patch }
    return payments[i]
  })
})

afterAll(() => setEmailSender())

async function issuedInvoice(id = I1, p: Partial<Invoice> = {}) {
  invoices.push(inv({ id, ...p }))
  lines.push(line(id, p.total_minor ?? 200_000))
  return BillingService.issue(viewer, id, NOW)
}

describe("issuing: gap-free numbers", () => {
  it("numbers only when issuing, in order, with a QR reference and due date from the terms", async () => {
    invoices.push(inv({ id: "draft-only" }))
    const a = await issuedInvoice(I1)
    const b = await issuedInvoice(I2)
    expect([a.invoice_number, b.invoice_number]).toEqual(["2027-00001", "2027-00002"])
    expect(a.qr_reference).toBe(qrReference("2027", 1))
    expect(a.due_date).toBe("2027-03-31")
    expect(a.pdf_document_id).toBe("doc1")
    expect(invoices.find((i) => i.id === "draft-only")!.invoice_number).toBeNull()
  })

  it("a draft that fails validation doesn't use up a number", async () => {
    invoices.push(inv({ id: "empty", total_minor: 0 }))
    await expect(BillingService.issue(viewer, "empty", NOW)).rejects.toThrow(/lines/)
    expect((await issuedInvoice(I1)).invoice_number).toBe("2027-00001")
  })

  it("refuses without an account, before numbering", async () => {
    settings.billing = { ...DEFAULT_BILLING_SETTINGS }
    invoices.push(inv({}))
    lines.push(line(I1))
    await expect(BillingService.issue(viewer, I1, NOW)).rejects.toBeInstanceOf(BillingSetupError)
    expect(seq).toBe(0)
  })

  it("uses a SCOR reference with a plain IBAN", async () => {
    settings.billing = { ...DEFAULT_BILLING_SETTINGS, iban: "CH9300762011623852957" }
    expect((await issuedInvoice()).qr_reference).toMatch(/^RF\d{2}2027/)
  })

  it("issued invoices can't be deleted or issued twice; voiding keeps the number", async () => {
    await issuedInvoice()
    await expect(BillingService.deleteDraft(viewer, I1)).rejects.toBeInstanceOf(BillingConflictError)
    await expect(BillingService.issue(viewer, I1, NOW)).rejects.toBeInstanceOf(BillingConflictError)
    const v = await BillingService.void(viewer, I1)
    expect(v).toMatchObject({ status: "void", invoice_number: "2027-00001" })
  })

  it("can't void an invoice with payments", async () => {
    await issuedInvoice()
    await BillingPaymentsService.recordManual(viewer, { billing_id: I1, amount_minor: 1_000, paid_at: "2027-03-05", method: "cash" }, NOW)
    await expect(BillingService.void(viewer, I1)).rejects.toThrow(/Payments/)
  })
})

describe("payments", () => {
  it("partial then full payment moves the status", async () => {
    await issuedInvoice()
    await BillingPaymentsService.recordManual(viewer, { billing_id: I1, amount_minor: 50_000, paid_at: "2027-03-05", method: "bank_transfer" }, NOW)
    expect(invoices[0]).toMatchObject({ status: "partially_paid", paid_minor: 50_000 })
    await BillingPaymentsService.recordManual(viewer, { billing_id: I1, amount_minor: 150_000, paid_at: "2027-03-06", method: "bank_transfer" }, NOW)
    expect(invoices[0]).toMatchObject({ status: "paid", paid_minor: 200_000 })
  })

  it("an unpaid invoice past its due date becomes overdue", async () => {
    await issuedInvoice()
    await applyPayments(T, I1, "2027-04-01")
    expect(invoices[0].status).toBe("overdue")
  })

  it("camt import matches by reference, queues the rest, and ignores a re-upload", async () => {
    const issued = await issuedInvoice()
    const xml = camt054([
      { ref: issued.qr_reference!, amount: "2000.00", key: "A1" },
      { ref: null, amount: "99.00", key: "A2" },
    ])
    const r = await BillingPaymentsService.importCamt(viewer, xml, NOW)
    expect(r).toMatchObject({ imported: 2, matched: 1, unmatched: 1, duplicates: 0 })
    expect(invoices[0]).toMatchObject({ status: "paid", paid_minor: 200_000 })
    expect(payments[0]).toMatchObject({ billing_id: I1, family_id: FAM, method: "qr_bill", source: "camt054" })

    const again = await BillingPaymentsService.importCamt(viewer, xml, NOW)
    expect(again).toMatchObject({ imported: 0, duplicates: 2 })
    expect(payments).toHaveLength(2)
  })

  it("a reference to a voided invoice goes to the queue; matching by hand books it", async () => {
    const issued = await issuedInvoice(I1)
    await issuedInvoice(I2)
    await BillingService.void(viewer, I1)
    await BillingPaymentsService.importCamt(viewer, camt054([{ ref: issued.qr_reference!, amount: "2000.00", key: "B1" }]), NOW)
    const queue = await BillingPaymentsService.queue(T)
    expect(queue).toHaveLength(1)
    expect(queue[0].suggestions.map((s) => s.id)).toEqual([I2]) // same open amount
    await BillingPaymentsService.match(viewer, queue[0].id, { billing_id: I2 }, NOW)
    expect(invoices.find((i) => i.id === I2)!.status).toBe("paid")
  })
})

describe("dunning", () => {
  it("sends level 1 once (idempotent), adds no fee, then level 2 with its fee after the gap", async () => {
    settings["billing.dunning"] = { ...DEFAULT_DUNNING, enabled: true }
    const createOnce = vi.spyOn(NotificationsService, "createOnce").mockResolvedValue(true as never)
    await issuedInvoice(I1)
    invoices[0].due_date = "2027-03-31"

    const day1 = await BillingDunningService.runDaily(new Date("2027-04-10T06:30:00Z"))
    expect(day1).toMatchObject({ overdue_marked: 1, reminders: 1, emails: 1, digests: 1 })
    expect(invoices[0]).toMatchObject({ status: "overdue", reminder_level: 1, total_minor: 200_000 })
    expect(emails[0].subject).toBe("Payment reminder: invoice 2027-00001")
    expect(createOnce).toHaveBeenCalledWith(expect.objectContaining({ type: "billing_reminders" }), "billing_reminders:2027-04-10:role-admin")

    const again = await BillingDunningService.runDaily(new Date("2027-04-10T07:00:00Z"))
    expect(again.reminders).toBe(0)
    expect(emails).toHaveLength(1)

    await BillingDunningService.runDaily(new Date("2027-04-30T06:30:00Z"))
    expect(invoices[0]).toMatchObject({ reminder_level: 2, total_minor: 202_000, subtotal_minor: 202_000 })
    expect(lines.filter((l) => l.billing_id === I1 && l.line_type === "fee")).toHaveLength(1)
  })

  it("does nothing but mark overdue when dunning is off", async () => {
    await issuedInvoice()
    invoices[0].due_date = "2027-03-31"
    const r = await BillingDunningService.runDaily(new Date("2027-06-01T06:30:00Z"))
    expect(r).toMatchObject({ overdue_marked: 1, reminders: 0 })
    expect(emails).toHaveLength(0)
  })
})

function camt054(entries: { ref: string | null; amount: string; key: string }[]): string {
  const tx = entries.map((e) => `
    <Ntry><Amt Ccy="CHF">${e.amount}</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2027-03-10</Dt></BookgDt>
      <NtryDtls><TxDtls><Refs><AcctSvcrRef>${e.key}</AcctSvcrRef></Refs><Amt Ccy="CHF">${e.amount}</Amt><CdtDbtInd>CRDT</CdtDbtInd>
        <RltdPties><Dbtr><Pty><Nm>Anna Meier</Nm></Pty></Dbtr></RltdPties>
        ${e.ref ? `<RmtInf><Strd><CdtrRefInf><Tp><CdOrPrtry><Prtry>QRR</Prtry></CdOrPrtry></Tp><Ref>${e.ref}</Ref></CdtrRefInf></Strd></RmtInf>` : "<RmtInf><Ustrd>Kita März</Ustrd></RmtInf>"}
      </TxDtls></NtryDtls></Ntry>`).join("")
  return `<?xml version="1.0"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.054.001.08"><BkToCstmrDbtCdtNtfctn>
    <GrpHdr><MsgId>M1</MsgId></GrpHdr><Ntfctn><Id>N1</Id><Acct><Id><IBAN>CH4431999123000889012</IBAN></Id></Acct>${tx}</Ntfctn>
  </BkToCstmrDbtCdtNtfctn></Document>`
}
