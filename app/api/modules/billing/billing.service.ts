import { resolveSupported } from "@/lib/locale"
import { INVOICE_LANGUAGES } from "@/lib/billing/settings"
import { addDays, localToday } from "@/lib/zurich-time"
import { DEFAULT_DAY_UNITS, type DayUnits } from "@/lib/bookings"
import { parseSwissAddress, splitStreet, type StructuredAddress } from "@/lib/billing/address"
import { formatMinor, lineAmount, percentOf, roundQuantity, sumMinor } from "@/lib/billing/money"
import { numberingParts } from "@/lib/billing/numbering"
import { renderInvoicePdf, type InvoicePdfInput } from "@/lib/billing/pdf"
import { isValidQrReference, qrReference, scorReference } from "@/lib/billing/reference"
import type { DraftLine } from "@/lib/billing/run"
import type { BillingRules, BillingSettings, CreditorAddress, DunningSettings } from "@/lib/billing/settings"
import { derivedStatus, openMinor } from "@/lib/billing/status"
import { TenantSettingsService } from "../tenant_settings/tenant_settings.service"
import { SubsidiesRepository } from "../subsidies/subsidies.repository"
import { BillingRepository } from "./billing.repository"
import type { FamilyBilling, Invoice, InvoiceDetail, InvoiceLine, InvoiceListItem, Payment, PaymentView, Tariff } from "./billing.types"
import { createInvoiceSchema, tariffSchema, updateDraftSchema, type TariffInput } from "./billing.validation"
import { z } from "zod"

export class BillingNotFoundError extends Error {}
export class BillingInvalidError extends Error {}
export class BillingConflictError extends Error {}
/** Billing settings are incomplete (no IBAN, no creditor address…). */
export class BillingSetupError extends Error {}

export type Viewer = { tenantId: string; userId: string }

export type BillingContext = {
  settings: BillingSettings
  rules: BillingRules
  dunning: DunningSettings
  units: DayUnits
  currency: { id: string; code: string } | null
  currencies: { id: string; currency: string }[]
  /** Resolved creditor (settings, else tenant_legal_info); null when incomplete. */
  creditor: CreditorAddress | null
}

const COUNTRY: Record<string, string> = { switzerland: "CH", schweiz: "CH", suisse: "CH", svizzera: "CH", liechtenstein: "LI" }

/** Creditor from Settings → Legal & registration, when it is complete enough for a QR-bill. */
export function creditorFromLegal(
  legal: { legal_entity_name: string | null; street: string | null; postal_code: string | null; city: string | null; country: string | null } | null,
  tenantName: string | null,
): CreditorAddress | null {
  if (!legal) return null
  const name = (legal.legal_entity_name || tenantName || "").trim()
  const raw = (legal.country ?? "").trim()
  const country = /^[A-Za-z]{2}$/.test(raw) ? raw.toUpperCase() : COUNTRY[raw.toLowerCase()] ?? null
  if (!name || !legal.street?.trim() || !legal.postal_code?.trim() || !legal.city?.trim() || !country) return null
  const street = splitStreet(legal.street)
  return { name: name.slice(0, 70), ...street, postal_code: legal.postal_code.trim(), city: legal.city.trim(), country }
}

export async function billingContext(tenantId: string): Promise<BillingContext> {
  const [settings, rules, dunning, units, currencies, legal, tenantName] = await Promise.all([
    TenantSettingsService.get(tenantId, "billing"),
    TenantSettingsService.get(tenantId, "billing.rules"),
    TenantSettingsService.get(tenantId, "billing.dunning"),
    TenantSettingsService.get(tenantId, "booking.day_units").catch(() => DEFAULT_DAY_UNITS),
    BillingRepository.currencies(tenantId),
    BillingRepository.legalInfo(tenantId),
    BillingRepository.tenantName(tenantId),
  ])
  const cur = (settings.currency_id && currencies.find((c) => c.id === settings.currency_id)) || currencies.find((c) => c.currency === "CHF") || null
  return {
    settings, rules, dunning, units: units as DayUnits, currencies,
    currency: cur ? { id: cur.id, code: cur.currency } : null,
    creditor: settings.creditor ?? creditorFromLegal(legal, tenantName),
  }
}

export function totalsFor(lines: { amount_minor: number }[], vat: { enabled: boolean; rate_percent: number }): { subtotal_minor: number; vat_minor: number; total_minor: number } {
  const subtotal = sumMinor(lines.map((l) => l.amount_minor))
  const vatMinor = vat.enabled && subtotal > 0 ? percentOf(subtotal, vat.rate_percent) : 0
  return { subtotal_minor: subtotal, vat_minor: vatMinor, total_minor: subtotal + vatMinor }
}

function toDraftLines(lines: z.infer<typeof createInvoiceSchema>["lines"]): DraftLine[] {
  return lines.map((l) => {
    const quantity = roundQuantity(l.quantity)
    return { kid_id: l.kid_id, booking_id: null, description: l.description, quantity, unit_price_minor: l.unit_price_minor, amount_minor: lineAmount(quantity, l.unit_price_minor), line_type: l.line_type }
  })
}

const codeOf = (ctx: { currencies: { id: string; currency: string }[] }, id: string | null) => ctx.currencies.find((c) => c.id === id)?.currency ?? "CHF"

export async function listItems(tenantId: string, invoices: Invoice[], ctx: { currencies: { id: string; currency: string }[] }, today: string): Promise<InvoiceListItem[]> {
  const [families, programs] = await Promise.all([
    BillingRepository.families(tenantId, [...new Set(invoices.map((i) => i.family_id).filter((x): x is string => !!x))]),
    SubsidiesRepository.programs(tenantId, [...new Set(invoices.filter((i) => i.payer_type === "subsidy_program" && i.payer_id).map((i) => i.payer_id as string))]),
  ])
  const names = new Map(families.map((f) => [f.id, f.name]))
  const programNames = new Map(programs.map((p) => [p.id, p.name]))
  return invoices.map((i) => ({
    ...i,
    family_name: i.family_id ? names.get(i.family_id) ?? null : i.payer_type === "subsidy_program" ? (i.payer_id && programNames.get(i.payer_id)) || "Subsidy programme" : null,
    currency: codeOf(ctx, i.currency_id),
    open_minor: i.status === "void" || i.status === "draft" ? 0 : openMinor(i),
    display_status: derivedStatus(i, today),
  }))
}

export async function paymentViews(tenantId: string, payments: Payment[], ctx: { currencies: { id: string; currency: string }[] }): Promise<PaymentView[]> {
  const [invoices, families] = await Promise.all([
    BillingRepository.invoices(tenantId, { ids: [...new Set(payments.map((p) => p.billing_id).filter((x): x is string => !!x))] }),
    BillingRepository.families(tenantId, [...new Set(payments.map((p) => p.family_id).filter((x): x is string => !!x))]),
  ])
  const numbers = new Map(invoices.map((i) => [i.id, i.invoice_number]))
  const names = new Map(families.map((f) => [f.id, f.name]))
  return payments.map((p) => ({
    ...p, currency: codeOf(ctx, p.currency_id),
    invoice_number: p.billing_id ? numbers.get(p.billing_id) ?? null : null,
    family_name: p.family_id ? names.get(p.family_id) ?? null : null,
  }))
}

/** Recomputes paid_minor and the status of an invoice from its payments. */
export async function applyPayments(tenantId: string, billingId: string, today: string): Promise<void> {
  const inv = await BillingRepository.invoice(tenantId, billingId)
  if (!inv || inv.status === "draft" || inv.status === "void") return
  const paid = sumMinor((await BillingRepository.payments(tenantId, { billingIds: [billingId] })).map((p) => p.amount_minor))
  const status = derivedStatus({ ...inv, paid_minor: paid }, today)
  if (paid !== inv.paid_minor || status !== inv.status) await BillingRepository.updateInvoice(tenantId, billingId, { paid_minor: paid, status })
}

async function invoiceOr404(tenantId: string, id: string): Promise<Invoice> {
  const inv = await BillingRepository.invoice(tenantId, id)
  if (!inv) throw new BillingNotFoundError("Invoice not found")
  return inv
}

async function debtorFor(tenantId: string, inv: Invoice): Promise<{ name: string; address: StructuredAddress | null; language?: string | null }> {
  if (!inv.family_id) {
    const program = inv.payer_type === "subsidy_program" && inv.payer_id ? await SubsidiesRepository.program(tenantId, inv.payer_id) : null
    const name = (program?.payer_name || program?.name || "Subsidy programme").slice(0, 70)
    const parsed = parseSwissAddress(program?.payer_address)
    return { name, address: parsed ? { name, ...parsed } : null }
  }
  const [families, parents] = await Promise.all([BillingRepository.families(tenantId, [inv.family_id]), BillingRepository.parents(tenantId, [inv.family_id])])
  const first = parents[0]
  const name = first ? `${first.firstname} ${first.lastname}`.trim() : families[0]?.name ?? "Family"
  const withAddress = parents.find((p) => parseSwissAddress(p.address))
  const parsed = withAddress ? parseSwissAddress(withAddress.address) : null
  // The family's language: the first guardian who chose one (else the billing settings' language).
  const language = parents.find((p) => p.preferred_language)?.preferred_language ?? null
  return { name, address: parsed ? { name: name.slice(0, 70), ...parsed } : null, language }
}

/** Account for the invoice's reference: QR-IBAN for a QRR reference, IBAN for SCOR. */
function accountFor(ctx: BillingContext, reference: string): string {
  const qrr = isValidQrReference(reference)
  const account = qrr ? ctx.settings.qr_iban : ctx.settings.iban
  if (!account) throw new BillingSetupError(qrr ? "This invoice has a QR reference: enter the QR-IBAN in billing settings" : "Enter the IBAN in billing settings")
  return account
}

export async function pdfInput(tenantId: string, inv: Invoice, ctx: BillingContext, opts: { reminder?: boolean } = {}): Promise<InvoicePdfInput> {
  if (!inv.invoice_number || !inv.qr_reference || !inv.issued_at) throw new BillingInvalidError("Only issued invoices have a PDF")
  if (!ctx.creditor) throw new BillingSetupError("Enter the creditor name and address in billing settings (or complete Legal & registration)")
  const [lines, debtor] = await Promise.all([BillingRepository.lines(tenantId, [inv.id]), debtorFor(tenantId, inv)])
  const vatMinor = inv.total_minor - inv.subtotal_minor
  return {
    language: resolveSupported(INVOICE_LANGUAGES, debtor.language, ctx.settings.language),
    currency: codeOf(ctx, inv.currency_id),
    creditor: ctx.creditor,
    account: accountFor(ctx, inv.qr_reference),
    reference: inv.qr_reference,
    debtor: debtor.address,
    debtor_name: debtor.name,
    invoice_number: inv.invoice_number,
    issued_on: localToday(new Date(inv.issued_at)),
    due_date: inv.due_date,
    period: inv.period_start && inv.period_end ? { start: inv.period_start, end: inv.period_end } : null,
    lines: lines.map((l) => ({ description: l.description, quantity: l.quantity, unit_price_minor: l.unit_price_minor, amount_minor: l.amount_minor })),
    subtotal_minor: inv.subtotal_minor,
    vat: vatMinor !== 0 ? { rate_percent: ctx.settings.vat.rate_percent, amount_minor: vatMinor, number: ctx.settings.vat.number } : null,
    total_minor: inv.total_minor,
    reminder: opts.reminder && inv.reminder_level > 0 ? { level: inv.reminder_level, paid_minor: inv.paid_minor, open_minor: openMinor(inv) } : null,
  }
}

/** The stored PDF of an issued invoice, generated (and stored) if it doesn't exist yet. */
async function ensurePdf(tenantId: string, inv: Invoice, ctx: BillingContext): Promise<string> {
  if (inv.pdf_document_id) {
    const path = await BillingRepository.documentPath(tenantId, inv.pdf_document_id)
    if (path) return path
  }
  const pdf = await renderInvoicePdf(await pdfInput(tenantId, inv, ctx))
  const path = `invoices/${tenantId}/${inv.id}/${inv.invoice_number!.replace(/[^A-Za-z0-9._-]/g, "_")}_${Date.now()}.pdf`
  const docId = await BillingRepository.storePdf(tenantId, inv.id, path, pdf)
  await BillingRepository.updateInvoice(tenantId, inv.id, { pdf_document_id: docId })
  return path
}

/**
 * A family invoice is voided or its draft deleted: the programme lines mirroring its subsidy
 * deductions come off the programmes' DRAFT invoices (a draft left empty is deleted). Lines on an
 * issued programme invoice stay; a new run doesn't charge the same decision and month twice.
 */
async function detachFromPrograms(tenantId: string, familyInvoiceId: string): Promise<string[]> {
  const lines = await BillingRepository.linesBySource(tenantId, [familyInvoiceId])
  if (!lines.length) return []
  const vat = (await billingContext(tenantId)).settings.vat
  const warnings: string[] = []
  for (const programInvoiceId of new Set(lines.map((l) => l.billing_id))) {
    const own = lines.filter((l) => l.billing_id === programInvoiceId)
    const p = await BillingRepository.invoice(tenantId, programInvoiceId)
    if (!p || p.status === "void") continue
    if (p.status === "draft") {
      await BillingRepository.deleteLines(tenantId, own.map((l) => l.id))
      const rest = await BillingRepository.lines(tenantId, [programInvoiceId])
      if (!rest.length) await BillingRepository.deleteDraft(tenantId, programInvoiceId)
      else {
        const t = totalsFor(rest, vat)
        await BillingRepository.updateInvoice(tenantId, programInvoiceId, { subtotal_minor: t.subtotal_minor, total_minor: t.total_minor }, { status: ["draft"] })
      }
    } else {
      warnings.push(`Programme invoice ${p.invoice_number} (issued) still charges ${formatMinor(sumMinor(own.map((l) => l.amount_minor)))} for this invoice's subsidies; a new run won't charge them again`)
    }
  }
  return warnings
}

/** Linked subsidy lines of a draft must come back unchanged from an edit; their links are kept. */
function keepSubsidyLinks(existing: InvoiceLine[], next: DraftLine[]): DraftLine[] {
  const linked = existing.filter((l) => l.kid_subsidy_id)
  if (!linked.length) return next
  const out = next.map((l) => ({ ...l }))
  const used = new Set<number>()
  for (const l of linked) {
    const i = out.findIndex((n, j) => !used.has(j) && n.line_type === "subsidy" && n.amount_minor === l.amount_minor && n.description === l.description)
    if (i < 0) throw new BillingConflictError("Subsidy lines come from the monthly run and can't be changed here: void the invoice and run the month again, or change the subsidy")
    used.add(i)
    out[i] = { ...out[i], kid_id: l.kid_id, booking_id: l.booking_id, kid_subsidy_id: l.kid_subsidy_id, source_billing_id: l.source_billing_id }
  }
  return out
}

export const BillingService = {
  context: billingContext,

  async list(tenantId: string, f: { status?: string; familyId?: string; limit?: number } = {}, now = new Date()): Promise<InvoiceListItem[]> {
    const ctx = { currencies: await BillingRepository.currencies(tenantId) }
    const statuses = f.status ? f.status.split(",").filter(Boolean) : undefined
    return listItems(tenantId, await BillingRepository.invoices(tenantId, { statuses, familyId: f.familyId, limit: f.limit }), ctx, localToday(now))
  },

  async get(tenantId: string, id: string, now = new Date()): Promise<InvoiceDetail> {
    const inv = await invoiceOr404(tenantId, id)
    const ctx = { currencies: await BillingRepository.currencies(tenantId) }
    const [[item], lines, payments] = await Promise.all([
      listItems(tenantId, [inv], ctx, localToday(now)),
      BillingRepository.lines(tenantId, [id]),
      BillingRepository.payments(tenantId, { billingIds: [id] }),
    ])
    return { ...item, lines, payments: await paymentViews(tenantId, payments, ctx), vat_minor: inv.total_minor - inv.subtotal_minor }
  },

  /** A draft entered by hand (extras, corrections, subsidy programme invoices). */
  async createManual(v: Viewer, raw: unknown): Promise<Invoice> {
    const input = createInvoiceSchema.parse(raw)
    const ctx = await billingContext(v.tenantId)
    if (!ctx.currency) throw new BillingSetupError("No invoice currency: add a CHF currency")
    if (input.family_id && !(await BillingRepository.families(v.tenantId, [input.family_id])).length) throw new BillingNotFoundError("Family not found")
    if (input.payer_id && !(await SubsidiesRepository.program(v.tenantId, input.payer_id))) throw new BillingNotFoundError("Programme not found")
    const lines = toDraftLines(input.lines)
    const t = totalsFor(lines, ctx.settings.vat)
    if (t.total_minor < 0) throw new BillingInvalidError("The total can't be negative")
    return BillingRepository.insertDraft({
      tenant_id: v.tenantId, family_id: input.family_id, payer_type: input.payer_type, payer_id: input.payer_type === "subsidy_program" ? input.payer_id : null, currency_id: ctx.currency.id,
      period_start: input.period_start, period_end: input.period_end, due_date: input.due_date,
      subtotal_minor: t.subtotal_minor, total_minor: t.total_minor,
    }, lines)
  },

  async updateDraft(v: Viewer, id: string, raw: unknown): Promise<Invoice> {
    const patch = updateDraftSchema.parse(raw)
    const inv = await invoiceOr404(v.tenantId, id)
    if (inv.status !== "draft") throw new BillingConflictError("Only drafts can be changed; void the invoice and create a new one")
    const ctx = await billingContext(v.tenantId)
    const update: Partial<Invoice> = {}
    if (patch.period_start !== undefined) update.period_start = patch.period_start ?? null
    if (patch.period_end !== undefined) update.period_end = patch.period_end ?? null
    if (patch.due_date !== undefined) update.due_date = patch.due_date ?? null
    if (patch.lines) {
      const lines = keepSubsidyLinks(await BillingRepository.lines(v.tenantId, [id]), toDraftLines(patch.lines))
      const t = totalsFor(lines, ctx.settings.vat)
      if (t.total_minor < 0) throw new BillingInvalidError("The total can't be negative")
      await BillingRepository.replaceLines(v.tenantId, id, lines)
      update.subtotal_minor = t.subtotal_minor
      update.total_minor = t.total_minor
    }
    const saved = await BillingRepository.updateInvoice(v.tenantId, id, update, { status: ["draft"] })
    if (!saved) throw new BillingConflictError("The invoice was issued meanwhile")
    return saved
  },

  async deleteDraft(v: Viewer, id: string): Promise<Invoice & { warnings: string[] }> {
    const inv = await invoiceOr404(v.tenantId, id)
    if (inv.status !== "draft") throw new BillingConflictError("Only drafts can be deleted; issued invoices keep their number and are voided instead")
    // Before the delete: afterwards the programme lines' link is gone (on delete set null).
    const warnings = inv.payer_type === "family" ? await detachFromPrograms(v.tenantId, id) : []
    if (!(await BillingRepository.deleteDraft(v.tenantId, id))) throw new BillingConflictError("The invoice was issued meanwhile")
    return { ...inv, warnings }
  },

  /**
   * Draft → issued: the database assigns the next gap-free number (issue_invoice); then the QR
   * reference (QRR with a QR-IBAN, else SCOR) and the PDF. If the PDF fails, the invoice stays
   * issued and its PDF is generated on the next download.
   */
  async issue(v: Viewer, id: string, now = new Date()): Promise<Invoice> {
    const inv = await invoiceOr404(v.tenantId, id)
    if (inv.status !== "draft") throw new BillingConflictError("This invoice is already issued")
    const lines = await BillingRepository.lines(v.tenantId, [id])
    // A total of 0 is allowed when a subsidy covers everything: issued as a statement, nothing to pay.
    const coveredBySubsidy = inv.total_minor === 0 && lines.some((l) => l.line_type === "subsidy")
    if (!lines.length || inv.total_minor < 0 || (inv.total_minor === 0 && !coveredBySubsidy)) throw new BillingInvalidError("An invoice needs lines and a total above 0")
    const ctx = await billingContext(v.tenantId)
    if (!ctx.settings.qr_iban && !ctx.settings.iban) throw new BillingSetupError("Enter an IBAN or QR-IBAN in billing settings")
    if (!ctx.creditor) throw new BillingSetupError("Enter the creditor name and address in billing settings (or complete Legal & registration)")
    const code = codeOf(ctx, inv.currency_id)
    if (code !== "CHF" && code !== "EUR") throw new BillingSetupError("QR-bills can only be issued in CHF or EUR")

    const today = localToday(now)
    const parts = numberingParts(ctx.settings.numbering, Number(today.slice(0, 4)))
    if (!inv.due_date) await BillingRepository.updateInvoice(v.tenantId, id, { due_date: addDays(today, ctx.settings.payment_terms_days) }, { status: ["draft"] })
    const res = await BillingRepository.issue({ tenantId: v.tenantId, id, ...parts, issuedAt: now.toISOString() })
    if (res.code === "NOT_FOUND") throw new BillingNotFoundError("Invoice not found")
    if (res.code !== "ISSUED") throw new BillingConflictError("This invoice is already issued")

    const reference = ctx.settings.qr_iban ? qrReference(parts.scope, res.seq) : scorReference(parts.scope, res.seq)
    const issued = (await BillingRepository.updateInvoice(v.tenantId, id, { qr_reference: reference }))!
    try {
      await ensurePdf(v.tenantId, issued, ctx)
    } catch (e) {
      console.error(`[billing] PDF for ${issued.invoice_number}`, e)
    }
    if (coveredBySubsidy) await applyPayments(v.tenantId, id, today) // nothing to pay → paid
    return (await BillingRepository.invoice(v.tenantId, id))!
  },

  /** Voids an issued invoice (keeps its number). Not when payments are booked on it. */
  async void(v: Viewer, id: string): Promise<Invoice & { warnings: string[] }> {
    const inv = await invoiceOr404(v.tenantId, id)
    if (inv.status === "draft") throw new BillingConflictError("Delete a draft instead of voiding it")
    if (inv.status === "void") throw new BillingConflictError("Already void")
    if (inv.paid_minor > 0) throw new BillingConflictError("Payments are booked on this invoice: move them first")
    // "paid" with nothing paid = a statement fully covered by a subsidy.
    const saved = await BillingRepository.updateInvoice(v.tenantId, id, { status: "void" }, { status: ["issued", "overdue", "partially_paid", "paid"] })
    if (!saved) throw new BillingConflictError("The invoice changed meanwhile")
    let warnings: string[] = []
    if (inv.payer_type === "family") warnings = await detachFromPrograms(v.tenantId, id)
    else if ((await BillingRepository.lines(v.tenantId, [id])).some((l) => l.source_billing_id)) {
      warnings = ["The families' invoices still deduct these subsidies: create a corrected invoice to the programme"]
    }
    return { ...saved, warnings }
  },

  /** Signed URL of the stored PDF; `reminder` renders a fresh reminder PDF (open amount) instead. */
  async pdf(tenantId: string, id: string, opts: { reminder?: boolean } = {}): Promise<{ url: string } | { pdf: Buffer; filename: string }> {
    const inv = await invoiceOr404(tenantId, id)
    if (inv.status === "draft") throw new BillingInvalidError("Drafts have no PDF yet")
    const ctx = await billingContext(tenantId)
    if (opts.reminder) {
      return { pdf: await renderInvoicePdf(await pdfInput(tenantId, inv, ctx, { reminder: true })), filename: `reminder-${inv.invoice_number}.pdf` }
    }
    const path = await ensurePdf(tenantId, inv, ctx)
    const url = await BillingRepository.signedUrl(path)
    if (!url) throw new Error("Could not sign the PDF link")
    return { url }
  },

  /** Balance per family = issued (non-void) invoices − payments, in minor units. */
  async balances(tenantId: string, familyIds?: string[]): Promise<Map<string, number>> {
    const { invoices, payments } = await BillingRepository.balanceRows(tenantId, familyIds)
    const out = new Map<string, number>()
    for (const i of invoices) out.set(i.family_id, (out.get(i.family_id) ?? 0) + Number(i.total_minor))
    for (const p of payments) out.set(p.family_id, (out.get(p.family_id) ?? 0) - Number(p.amount_minor))
    return out
  },

  async forFamily(tenantId: string, familyId: string, now = new Date()): Promise<FamilyBilling> {
    if (!(await BillingRepository.families(tenantId, [familyId])).length) throw new BillingNotFoundError("Family not found")
    const ctx = await billingContext(tenantId)
    const [invoices, payments, balances] = await Promise.all([
      BillingRepository.invoices(tenantId, { familyId }),
      BillingRepository.payments(tenantId, { familyId }),
      BillingService.balances(tenantId, [familyId]),
    ])
    return {
      family_id: familyId,
      balance_minor: balances.get(familyId) ?? 0,
      currency: ctx.currency?.code ?? "CHF",
      invoices: await listItems(tenantId, invoices, ctx, localToday(now)),
      payments: await paymentViews(tenantId, payments, ctx),
    }
  },

  // ── Tariffs ─────────────────────────────────────────────────────────────────────────────────
  async tariffs(tenantId: string): Promise<(Tariff & { currency: string })[]> {
    const [tariffs, currencies] = await Promise.all([BillingRepository.tariffs(tenantId), BillingRepository.currencies(tenantId)])
    return tariffs.map((t) => ({ ...t, currency: codeOf({ currencies }, t.currency_id) }))
  },

  async saveTariff(v: Viewer, id: string | null, raw: unknown): Promise<Tariff> {
    const input: TariffInput = tariffSchema.parse(raw)
    const ctx = await billingContext(v.tenantId)
    const currencyId = input.currency_id ?? ctx.currency?.id
    if (!currencyId || !ctx.currencies.some((c) => c.id === currencyId)) throw new BillingInvalidError("Unknown currency")
    const row = { ...input, currency_id: currencyId }
    if (!id) return BillingRepository.insertTariff({ tenant_id: v.tenantId, ...row })
    if (!(await BillingRepository.tariff(v.tenantId, id))) throw new BillingNotFoundError("Tariff not found")
    return BillingRepository.updateTariff(v.tenantId, id, row)
  },

  async deleteTariff(v: Viewer, id: string): Promise<Tariff> {
    const t = await BillingRepository.tariff(v.tenantId, id)
    if (!t) throw new BillingNotFoundError("Tariff not found")
    await BillingRepository.deleteTariff(v.tenantId, id)
    return t
  },
}

export type { InvoiceLine }
