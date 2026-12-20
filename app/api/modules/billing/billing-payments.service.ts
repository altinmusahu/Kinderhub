import { localToday } from "@/lib/zurich-time"
import { parseCamt } from "@/lib/billing/camt"
import { isValidQrReference, isValidScorReference } from "@/lib/billing/reference"
import { openMinor } from "@/lib/billing/status"
import { BillingRepository } from "./billing.repository"
import { BillingConflictError, BillingInvalidError, BillingNotFoundError, applyPayments, billingContext, paymentViews, type Viewer } from "./billing.service"
import type { BankImportResult, Invoice, Payment, PaymentView } from "./billing.types"
import { manualPaymentSchema, matchPaymentSchema } from "./billing.validation"

const OPEN_STATUSES = new Set(["issued", "partially_paid", "overdue", "paid"])

/** An invoice a bank payment may be booked on: issued (any payment state), same currency. */
function canTake(inv: Invoice | undefined | null, currencyId: string): inv is Invoice {
  return !!inv && OPEN_STATUSES.has(inv.status) && inv.currency_id === currencyId
}

export type QueueItem = PaymentView & { suggestions: { id: string; invoice_number: string | null; family_name: string | null; open_minor: number }[] }

export const BillingPaymentsService = {
  /** A payment entered by hand, on an invoice or as a credit on a family. */
  async recordManual(v: Viewer, raw: unknown, now = new Date()): Promise<Payment> {
    const input = manualPaymentSchema.parse(raw)
    const ctx = await billingContext(v.tenantId)
    let familyId = input.family_id
    let currencyId = ctx.currency?.id ?? null
    if (input.billing_id) {
      const inv = await BillingRepository.invoice(v.tenantId, input.billing_id)
      if (!inv) throw new BillingNotFoundError("Invoice not found")
      if (!OPEN_STATUSES.has(inv.status)) throw new BillingConflictError("Payments can only be booked on issued invoices")
      familyId = inv.family_id
      currencyId = inv.currency_id
    } else if (!(await BillingRepository.families(v.tenantId, [familyId!])).length) {
      throw new BillingNotFoundError("Family not found")
    }
    if (!currencyId) throw new BillingInvalidError("No currency")
    const saved = await BillingRepository.insertPayment({
      tenant_id: v.tenantId, billing_id: input.billing_id, family_id: familyId, amount_minor: input.amount_minor, currency_id: currencyId,
      paid_at: input.paid_at, method: input.method, bank_reference: input.bank_reference, source: "manual", import_key: null,
      payer_name: null, created_by: v.userId,
    })
    if (!saved) throw new BillingConflictError("Payment already recorded")
    if (saved.billing_id) await applyPayments(v.tenantId, saved.billing_id, localToday(now))
    return saved
  },

  /**
   * camt.053 / camt.054 upload: every booked credit becomes a payment (once: import_key), matched
   * to the invoice whose QR / SCOR reference it carries; the rest goes to the manual match queue.
   */
  async importCamt(v: Viewer, xml: string, now = new Date()): Promise<BankImportResult> {
    const parsed = parseCamt(xml)
    const ctx = await billingContext(v.tenantId)
    const currencyIds = new Map(ctx.currencies.map((c) => [c.currency, c.id]))
    const existing = await BillingRepository.existingImportKeys(v.tenantId, parsed.credits.map((c) => c.import_key))
    const refs = [...new Set(parsed.credits.map((c) => c.reference).filter((r): r is string => !!r))]
    const byRef = await BillingRepository.invoicesByReference(v.tenantId, refs)

    const result: BankImportResult = {
      kind: parsed.kind, credits: parsed.credits.length, imported: 0, matched: 0, unmatched: 0, duplicates: 0, unknown_currency: 0, skipped: parsed.skipped,
    }
    const touched = new Set<string>()
    for (const c of parsed.credits) {
      if (existing.has(c.import_key)) { result.duplicates++; continue }
      const currencyId = currencyIds.get(c.currency)
      if (!currencyId) { result.unknown_currency++; continue }
      const inv = c.reference ? byRef.get(c.reference) : undefined
      const match = canTake(inv, currencyId) ? inv : null
      const structured = c.reference && (isValidQrReference(c.reference) || isValidScorReference(c.reference))
      const saved = await BillingRepository.insertPayment({
        tenant_id: v.tenantId, billing_id: match?.id ?? null, family_id: match?.family_id ?? null, amount_minor: c.amount_minor,
        currency_id: currencyId, paid_at: c.booked_on, method: structured ? "qr_bill" : "bank_transfer", bank_reference: c.reference,
        source: parsed.kind === "camt.053" ? "camt053" : "camt054", import_key: c.import_key, payer_name: c.payer_name ?? c.message,
        created_by: v.userId,
      })
      if (!saved) { result.duplicates++; continue }
      existing.add(c.import_key)
      result.imported++
      if (match) { result.matched++; touched.add(match.id) } else result.unmatched++
    }
    const today = localToday(now)
    for (const id of touched) await applyPayments(v.tenantId, id, today)
    return result
  },

  /** Payments not yet booked on an invoice or a family, with invoices whose open amount is the same. */
  async queue(tenantId: string, now = new Date()): Promise<QueueItem[]> {
    const ctx = await billingContext(tenantId)
    const [payments, open] = await Promise.all([
      BillingRepository.payments(tenantId, { unmatched: true, limit: 500 }),
      BillingRepository.invoices(tenantId, { statuses: ["issued", "partially_paid", "overdue"] }),
    ])
    const views = await paymentViews(tenantId, payments, ctx)
    const fams = new Map((await BillingRepository.families(tenantId, [...new Set(open.map((i) => i.family_id).filter((x): x is string => !!x))])).map((f) => [f.id, f.name]))
    void now
    return views.map((p) => ({
      ...p,
      suggestions: open
        .filter((i) => i.currency_id === p.currency_id && openMinor(i) === p.amount_minor)
        .slice(0, 5)
        .map((i) => ({ id: i.id, invoice_number: i.invoice_number, family_name: i.family_id ? fams.get(i.family_id) ?? null : null, open_minor: openMinor(i) })),
    }))
  },

  /** Book a payment on an invoice, or on a family as a credit, or back to the queue (both null). */
  async match(v: Viewer, id: string, raw: unknown, now = new Date()): Promise<Payment> {
    const input = matchPaymentSchema.parse(raw)
    const p = await BillingRepository.payment(v.tenantId, id)
    if (!p) throw new BillingNotFoundError("Payment not found")
    let patch: Partial<Payment>
    if (input.billing_id) {
      const inv = await BillingRepository.invoice(v.tenantId, input.billing_id)
      if (!inv) throw new BillingNotFoundError("Invoice not found")
      if (!canTake(inv, p.currency_id)) throw new BillingConflictError("This invoice can't take the payment (not issued, or another currency)")
      patch = { billing_id: inv.id, family_id: inv.family_id }
    } else if (input.family_id) {
      if (!(await BillingRepository.families(v.tenantId, [input.family_id])).length) throw new BillingNotFoundError("Family not found")
      patch = { billing_id: null, family_id: input.family_id }
    } else {
      patch = { billing_id: null, family_id: null }
    }
    const saved = await BillingRepository.updatePayment(v.tenantId, id, patch)
    const today = localToday(now)
    for (const b of new Set([p.billing_id, saved.billing_id])) if (b) await applyPayments(v.tenantId, b, today)
    return saved
  },

  /** Only manual payments can be deleted; bank payments are re-matched instead. */
  async delete(v: Viewer, id: string, now = new Date()): Promise<Payment> {
    const p = await BillingRepository.payment(v.tenantId, id)
    if (!p) throw new BillingNotFoundError("Payment not found")
    if (p.source !== "manual") throw new BillingConflictError("Payments from a bank file can't be deleted; book them elsewhere instead")
    await BillingRepository.deletePayment(v.tenantId, id)
    if (p.billing_id) await applyPayments(v.tenantId, p.billing_id, localToday(now))
    return p
  },
}
