import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }))

import { BillingRepository } from "@/app/api/modules/billing/billing.repository"
import { BillingRunService } from "@/app/api/modules/billing/billing-run.service"
import { BillingService } from "@/app/api/modules/billing/billing.service"
import type { Invoice, InvoiceLine } from "@/app/api/modules/billing/billing.types"
import { SubsidiesRepository } from "@/app/api/modules/subsidies/subsidies.repository"
import { TenantSettingsRepository } from "@/app/api/modules/tenant_settings/tenant_settings.repository"
import { DEFAULT_BILLING_SETTINGS } from "@/lib/billing/settings"
import type { DraftLine } from "@/lib/billing/run"
import type { RunSubsidy } from "@/lib/billing/subsidy"

const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const CHF = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
const P1 = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"
const viewer = { tenantId: T, userId: "u1" }
const NOW = new Date("2027-02-25T09:00:00Z")
const FULL_WEEK = { Monday: "full", Tuesday: "full", Wednesday: "full", Thursday: "full", Friday: "full" } as const

let invoices: Invoice[]
let lines: InvoiceLine[]
let n: number

const sub = (p: Partial<RunSubsidy>): RunSubsidy => ({
  id: "s1", kid_id: "k1", program_id: P1, program_name: "Gutscheine Bern", booking_id: null, valid_from: "2027-01-01", valid_until: null,
  amount_type: "fixed_month", amount_minor: 80_000, currency_id: CHF, percent: null, reference_number: "17", confirmed_care_percentage: null, status: "approved", ...p,
})

function store(billingId: string, ls: DraftLine[], from = 0) {
  ls.forEach((l, i) => lines.push({ ...l, id: `l${++n}`, tenant_id: T, billing_id: billingId, position: from + i, created_at: "x", kid_subsidy_id: l.kid_subsidy_id ?? null, source_billing_id: l.source_billing_id ?? null }))
}

beforeEach(() => {
  vi.restoreAllMocks()
  invoices = []; lines = []; n = 0
  vi.spyOn(TenantSettingsRepository, "findOne").mockImplementation(async (_t, key) => (key === "billing" ? ({ value: { ...DEFAULT_BILLING_SETTINGS, qr_iban: "CH4431999123000889012" } } as never) : null))
  vi.spyOn(BillingRepository, "currencies").mockResolvedValue([{ id: CHF, currency: "CHF" }])
  vi.spyOn(BillingRepository, "legalInfo").mockResolvedValue({ legal_entity_name: "Kita AG", street: "Bahnhofstrasse 1", postal_code: "3000", city: "Bern", country: "CH" })
  vi.spyOn(BillingRepository, "tenantName").mockResolvedValue("Kita")
  vi.spyOn(BillingRepository, "runBookings").mockResolvedValue([
    { id: "b1", kid_id: "k1", class_id: "c1", valid_from: "2026-08-01", valid_until: null, days: { ...FULL_WEEK }, care_percentage: 100, family_id: "f1", kid: { id: "k1", name: "Mia", date_of_birth: null } },
    { id: "b2", kid_id: "k2", class_id: "c1", valid_from: "2026-08-01", valid_until: null, days: { ...FULL_WEEK }, care_percentage: 100, family_id: "f2", kid: { id: "k2", name: "Leo", date_of_birth: null } },
  ])
  vi.spyOn(BillingRepository, "families").mockImplementation(async (_t, ids) =>
    [{ id: "f1", name: "Meier", plan: null, status: "Active" }, { id: "f2", name: "Frei", plan: null, status: "Active" }].filter((f) => !ids || ids.includes(f.id)))
  vi.spyOn(BillingRepository, "parents").mockResolvedValue([])
  vi.spyOn(BillingRepository, "runClasses").mockResolvedValue(new Map([["c1", { id: "c1", location_id: null, schedule: null }]]))
  vi.spyOn(BillingRepository, "runContracts").mockResolvedValue(new Map([
    ["b1", { booking_id: "b1", monthly_fee_minor: 200_000, currency_id: CHF }],
    ["b2", { booking_id: "b2", monthly_fee_minor: 150_000, currency_id: CHF }],
  ]))
  vi.spyOn(BillingRepository, "tariffs").mockResolvedValue([])
  vi.spyOn(BillingRepository, "invoicedForPeriod").mockImplementation(async (_t, start) =>
    new Map(invoices.filter((i) => i.payer_type === "family" && i.period_start === start && i.status !== "void").map((i) => [i.family_id!, i.invoice_number ?? "draft"])))
  vi.spyOn(SubsidiesRepository, "runSubsidies").mockResolvedValue([sub({}), sub({ id: "s2", kid_id: "k2", amount_type: "percentage", amount_minor: null, currency_id: null, percent: 50 })])
  vi.spyOn(SubsidiesRepository, "programs").mockImplementation(async (_t, ids) => (ids && !ids.length ? [] : [{ id: P1, name: "Gutscheine Bern" } as never]))
  vi.spyOn(SubsidiesRepository, "program").mockResolvedValue({ id: P1, name: "Gutscheine Bern", payer_name: "Stadt Bern, Familie", payer_address: "Predigergasse 5, 3011 Bern" } as never)

  vi.spyOn(BillingRepository, "insertDraft").mockImplementation(async (row, ls) => {
    if (row.payer_type === "subsidy_program" && invoices.some((i) => i.payer_type === "subsidy_program" && i.payer_id === row.payer_id && i.period_start === row.period_start && i.status === "draft")) {
      throw new (await import("@/app/api/modules/billing/billing.repository")).DuplicatePeriodError("dup")
    }
    const inv = { ...row, id: `inv${invoices.length + 1}`, status: "draft", invoice_number: null, amount: null, issued_at: null, paid_minor: 0, qr_reference: null,
      pdf_document_id: null, reminder_level: 0, last_reminder_at: null, updated_at: "x", invoice_seq: null, invoice_seq_scope: null } as Invoice
    invoices.push(inv)
    store(inv.id, ls)
    return inv
  })
  vi.spyOn(BillingRepository, "programDraft").mockImplementation(async (_t, pid, start) =>
    invoices.find((i) => i.payer_type === "subsidy_program" && i.payer_id === pid && i.period_start === start && i.status === "draft") ?? null)
  vi.spyOn(BillingRepository, "invoice").mockImplementation(async (_t, id) => invoices.find((i) => i.id === id) ?? null)
  vi.spyOn(BillingRepository, "invoices").mockImplementation(async (_t, f = {}) => invoices.filter((i) => !f.ids || f.ids.includes(i.id)))
  vi.spyOn(BillingRepository, "lines").mockImplementation(async (_t, ids) => lines.filter((l) => ids.includes(l.billing_id)))
  vi.spyOn(BillingRepository, "replaceLines").mockImplementation(async (_t, id, ls) => { lines = lines.filter((l) => l.billing_id !== id); store(id, ls) })
  vi.spyOn(BillingRepository, "addLine").mockImplementation(async (_t, id, l, pos) => { store(id, [l], pos) })
  vi.spyOn(BillingRepository, "linesBySource").mockImplementation(async (_t, ids) => lines.filter((l) => l.source_billing_id && ids.includes(l.source_billing_id)))
  vi.spyOn(BillingRepository, "linesBySubsidy").mockImplementation(async (_t, ids) => lines.filter((l) => l.kid_subsidy_id && ids.includes(l.kid_subsidy_id)))
  vi.spyOn(BillingRepository, "deleteLines").mockImplementation(async (_t, ids) => { lines = lines.filter((l) => !ids.includes(l.id)) })
  vi.spyOn(BillingRepository, "updateInvoice").mockImplementation(async (_t, id, patch, onlyIf) => {
    const i = invoices.findIndex((x) => x.id === id)
    if (i < 0 || (onlyIf?.status && !onlyIf.status.includes(invoices[i].status))) return null
    invoices[i] = { ...invoices[i], ...patch }
    return invoices[i]
  })
  vi.spyOn(BillingRepository, "deleteDraft").mockImplementation(async (_t, id) => {
    const before = invoices.length
    invoices = invoices.filter((i) => !(i.id === id && i.status === "draft"))
    lines = lines.filter((l) => invoices.some((i) => i.id === l.billing_id))
    return invoices.length < before
  })
  let seq = 0
  vi.spyOn(BillingRepository, "issue").mockImplementation(async ({ id, issuedAt }) => {
    const i = invoices.findIndex((x) => x.id === id)
    seq += 1
    invoices[i] = { ...invoices[i], status: "issued", invoice_seq: seq, invoice_number: `2027-${String(seq).padStart(5, "0")}`, issued_at: issuedAt }
    return { code: "ISSUED", seq, number: invoices[i].invoice_number! }
  })
  vi.spyOn(BillingRepository, "storePdf").mockResolvedValue("doc")
  vi.spyOn(BillingRepository, "documentPath").mockResolvedValue(null)
  vi.spyOn(BillingRepository, "payments").mockResolvedValue([])
})

const familyInvoice = (fid: string) => invoices.find((i) => i.family_id === fid && i.status !== "void" && i.payer_type === "family")!
const programInvoices = () => invoices.filter((i) => i.payer_type === "subsidy_program")
const subsidyTotalOnFamilies = () => -lines.filter((l) => l.line_type === "subsidy" && invoices.find((i) => i.id === l.billing_id)?.payer_type === "family" && invoices.find((i) => i.id === l.billing_id)?.status !== "void").reduce((s, l) => s + l.amount_minor, 0)

describe("monthly run with subsidies", () => {
  it("preview shows each programme's total and the per-child split", async () => {
    const p = await BillingRunService.preview(T, "2027-03")
    expect(p.programs).toEqual([{ program_id: P1, program_name: "Gutscheine Bern", children: 2, total_minor: 80_000 + 75_000 }])
    expect(p.families.find((f) => f.family_id === "f2")!.subsidies[0]).toMatchObject({ care_total_minor: 150_000, parent_share_minor: 75_000 })
  })

  it("one programme draft per month, filled across batches; it mirrors the parents' deductions exactly", async () => {
    const a = await BillingRunService.confirm(viewer, "2027-03", ["f1"])
    expect(a.program_invoices).toHaveLength(1)
    const b = await BillingRunService.confirm(viewer, "2027-03", ["f2"])
    expect(b.program_invoices).toEqual(a.program_invoices)
    expect(programInvoices()).toHaveLength(1)
    const prog = programInvoices()[0]
    expect(prog).toMatchObject({ family_id: null, payer_type: "subsidy_program", payer_id: P1, period_start: "2027-03-01", total_minor: 155_000, subtotal_minor: 155_000 })
    const progLines = lines.filter((l) => l.billing_id === prog.id)
    expect(progLines.map((l) => [l.kid_subsidy_id, l.amount_minor, l.source_billing_id])).toEqual([
      ["s1", 80_000, familyInvoice("f1").id], ["s2", 75_000, familyInvoice("f2").id],
    ])
    expect(prog.total_minor).toBe(subsidyTotalOnFamilies())
    expect(familyInvoice("f1").total_minor + 80_000).toBe(200_000)
  })

  it("deleting a family draft takes its line off the programme draft", async () => {
    await BillingRunService.confirm(viewer, "2027-03", ["f1", "f2"])
    await BillingService.deleteDraft(viewer, familyInvoice("f2").id)
    expect(programInvoices()[0].total_minor).toBe(80_000)
    await BillingService.deleteDraft(viewer, familyInvoice("f1").id)
    expect(programInvoices()).toHaveLength(0) // empty draft removed
  })

  it("issues the programme invoice to the programme's payer; a re-run after a void doesn't charge it twice", async () => {
    await BillingRunService.confirm(viewer, "2027-03", ["f1", "f2"])
    const prog = programInvoices()[0]
    await BillingService.issue(viewer, prog.id, NOW)
    const f1 = await BillingService.issue(viewer, familyInvoice("f1").id, NOW)
    const voided = await BillingService.void(viewer, f1.id)
    expect(voided.warnings[0]).toMatch(/still charges CHF 800.00/)
    const again = await BillingRunService.confirm(viewer, "2027-03", ["f1"])
    expect(again.created).toHaveLength(1)
    expect(again.program_invoices).toEqual([])
    expect(lines.filter((l) => l.billing_id === prog.id)).toHaveLength(2)
  })

  it("a fully subsidised family invoice is issued with total 0 and nothing to pay", async () => {
    vi.spyOn(SubsidiesRepository, "runSubsidies").mockResolvedValue([sub({ amount_minor: 200_000 })])
    await BillingRunService.confirm(viewer, "2027-03", ["f1"])
    const inv = await BillingService.issue(viewer, familyInvoice("f1").id, NOW)
    expect(inv).toMatchObject({ total_minor: 0, status: "paid" })
  })

  it("subsidy lines from the run can't be edited away on a draft", async () => {
    await BillingRunService.confirm(viewer, "2027-03", ["f1"])
    const id = familyInvoice("f1").id
    await expect(BillingService.updateDraft(viewer, id, { lines: [{ description: "Care", quantity: 1, unit_price_minor: 200_000, line_type: "tuition" }] }))
      .rejects.toThrow(/Subsidy lines come from the monthly run/)
    const current = lines.filter((l) => l.billing_id === id).map((l) => ({ description: l.description, quantity: l.quantity, unit_price_minor: l.unit_price_minor, line_type: l.line_type }))
    await BillingService.updateDraft(viewer, id, { lines: [...current, { description: "Extra", quantity: 1, unit_price_minor: 1_000, line_type: "extra" }] })
    expect(lines.find((l) => l.billing_id === id && l.line_type === "subsidy")).toMatchObject({ kid_subsidy_id: "s1" })
  })
})
