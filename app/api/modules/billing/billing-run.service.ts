import { draftFamilyInvoice, monthInfo, previousMonth, type FamilyDraft, type RunBooking, type RunKid } from "@/lib/billing/run"
import { BillingRepository, DuplicatePeriodError } from "./billing.repository"
import { BillingService, BillingSetupError, billingContext, type Viewer } from "./billing.service"
import type { RunPreview } from "./billing.types"

/**
 * Monthly run: preview (nothing is written) → confirm (drafts for the chosen families) →
 * issue (numbers, QR references, PDFs). Confirm recomputes with the same function as the preview.
 */
async function compute(tenantId: string, month: string): Promise<{ drafts: FamilyDraft[]; currency: { id: string; code: string }; invoiced: Map<string, string> }> {
  const m = monthInfo(month)
  const prev = monthInfo(previousMonth(month))
  const ctx = await billingContext(tenantId)
  if (!ctx.currency) throw new BillingSetupError("No invoice currency: add a CHF currency")
  const bookings = (await BillingRepository.runBookings(tenantId, m.start, m.end)).filter((b) => b.family_id)
  const familyIds = [...new Set(bookings.map((b) => b.family_id as string))]
  const kidIds = [...new Set(bookings.map((b) => b.kid_id))]
  const [families, classes, contracts, tariffs, absences, invoiced] = await Promise.all([
    BillingRepository.families(tenantId, familyIds),
    BillingRepository.runClasses(tenantId, [...new Set(bookings.map((b) => b.class_id))]),
    BillingRepository.runContracts(tenantId, bookings.map((b) => b.id)),
    BillingRepository.tariffs(tenantId),
    ctx.rules.absence.enabled ? BillingRepository.absences(tenantId, kidIds, prev.start, prev.end) : Promise.resolve(new Map<string, Set<string>>()),
    BillingRepository.invoicedForPeriod(tenantId, m.start),
  ])
  const byFamily = new Map<string, { bookings: RunBooking[]; kids: Map<string, RunKid> }>()
  for (const b of bookings) {
    const f = byFamily.get(b.family_id!) ?? { bookings: [] as RunBooking[], kids: new Map<string, RunKid>() }
    f.bookings.push(b)
    f.kids.set(b.kid.id, b.kid)
    byFamily.set(b.family_id!, f)
  }
  const drafts = families.map((fam) => {
    const f = byFamily.get(fam.id)!
    return draftFamilyInvoice({
      family: { id: fam.id, name: fam.name, plan: fam.plan }, kids: [...f.kids.values()], bookings: f.bookings, classes, contracts,
      tariffs, absences, month, currency_id: ctx.currency!.id, rules: ctx.rules, units: ctx.units, vat: ctx.settings.vat,
    })
  })
  return { drafts, currency: ctx.currency, invoiced }
}

export const BillingRunService = {
  async preview(tenantId: string, month: string): Promise<RunPreview> {
    const { drafts, currency, invoiced } = await compute(tenantId, month)
    const families = drafts.map((d) => ({ ...d, already_invoiced: invoiced.get(d.family_id) ?? null }))
    const ready = families.filter((f) => f.billable && !f.already_invoiced)
    return {
      month, label: monthInfo(month).label, currency: currency.code, families,
      totals: {
        families: families.length, billable: ready.length,
        total_minor: ready.reduce((s, f) => s + f.total_minor, 0),
        warnings: families.reduce((s, f) => s + f.warnings.length, 0),
      },
    }
  },

  /** Creates the drafts for the chosen families (skips families already invoiced or not billable). */
  async confirm(v: Viewer, month: string, familyIds: string[]): Promise<{ created: string[]; skipped: { family_id: string; reason: string }[] }> {
    const m = monthInfo(month)
    const { drafts, currency, invoiced } = await compute(v.tenantId, month)
    const wanted = new Set(familyIds)
    const created: string[] = []
    const skipped: { family_id: string; reason: string }[] = []
    for (const d of drafts) {
      if (!wanted.has(d.family_id)) continue
      if (invoiced.has(d.family_id)) { skipped.push({ family_id: d.family_id, reason: "Already invoiced for this month" }); continue }
      if (!d.billable) { skipped.push({ family_id: d.family_id, reason: d.warnings[0] ?? "Nothing to bill" }); continue }
      try {
        const inv = await BillingRepository.insertDraft({
          tenant_id: v.tenantId, family_id: d.family_id, payer_type: "family", payer_id: null, currency_id: currency.id,
          period_start: m.start, period_end: m.end, due_date: null, subtotal_minor: d.subtotal_minor, total_minor: d.total_minor,
        }, d.lines)
        created.push(inv.id)
      } catch (e) {
        if (e instanceof DuplicatePeriodError) skipped.push({ family_id: d.family_id, reason: e.message })
        else throw e
      }
    }
    for (const id of familyIds) if (!drafts.some((d) => d.family_id === id)) skipped.push({ family_id: id, reason: "No bookings this month" })
    return { created, skipped }
  },

  /** Issues drafts one by one (each its own number); returns what failed and why. */
  async issueMany(v: Viewer, ids: string[], now = new Date()): Promise<{ issued: { id: string; invoice_number: string | null }[]; failed: { id: string; error: string }[] }> {
    const issued: { id: string; invoice_number: string | null }[] = []
    const failed: { id: string; error: string }[] = []
    for (const id of ids) {
      try {
        const inv = await BillingService.issue(v, id, now)
        issued.push({ id, invoice_number: inv.invoice_number })
      } catch (e) {
        failed.push({ id, error: e instanceof Error ? e.message : "Failed" })
        if (e instanceof BillingSetupError) break // same for every invoice
      }
    }
    return { issued, failed }
  },
}
