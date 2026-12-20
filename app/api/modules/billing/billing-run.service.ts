import { draftFamilyInvoice, monthInfo, previousMonth, type DraftLine, type FamilyDraft, type MonthInfo, type RunBooking, type RunKid } from "@/lib/billing/run"
import { SubsidiesRepository } from "../subsidies/subsidies.repository"
import { BillingRepository, DuplicatePeriodError } from "./billing.repository"
import { BillingService, BillingSetupError, billingContext, totalsFor, type Viewer } from "./billing.service"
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
  const [families, classes, contracts, tariffs, absences, invoiced, subsidies] = await Promise.all([
    BillingRepository.families(tenantId, familyIds),
    BillingRepository.runClasses(tenantId, [...new Set(bookings.map((b) => b.class_id))]),
    BillingRepository.runContracts(tenantId, bookings.map((b) => b.id)),
    BillingRepository.tariffs(tenantId),
    ctx.rules.absence.enabled ? BillingRepository.absences(tenantId, kidIds, prev.start, prev.end) : Promise.resolve(new Map<string, Set<string>>()),
    BillingRepository.invoicedForPeriod(tenantId, m.start),
    SubsidiesRepository.runSubsidies(tenantId, kidIds, m.start, m.end),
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
      subsidies: subsidies.filter((s) => f.kids.has(s.kid_id)), currency_code: ctx.currency!.code,
    })
  })
  return { drafts, currency: ctx.currency, invoiced }
}

type ProgramLine = { program_id: string; line: DraftLine }

/** Positive lines mirroring a family invoice's subsidy deductions, one per child and decision. */
function programLines(d: FamilyDraft, familyInvoiceId: string, m: MonthInfo): ProgramLine[] {
  const out: ProgramLine[] = []
  for (const k of d.subsidies) {
    for (const i of k.items) {
      const deduction = d.lines.find((l) => l.line_type === "subsidy" && l.kid_subsidy_id === i.kid_subsidy_id)
      out.push({
        program_id: i.program_id,
        line: {
          kid_id: k.kid_id, booking_id: deduction?.booking_id ?? null, line_type: "subsidy", quantity: 1,
          unit_price_minor: i.subsidy_minor, amount_minor: i.subsidy_minor, kid_subsidy_id: i.kid_subsidy_id, source_billing_id: familyInvoiceId,
          description: `${k.kid_name} (${d.family_name})${i.reference_number ? `, ref ${i.reference_number}` : ""}, ${m.label}: ${i.detail}`,
        },
      })
    }
  }
  return out
}

/**
 * Adds the lines to each programme's draft invoice for the month (creating it if needed). One
 * draft per programme and month (unique index); once issued, a later run starts a new draft.
 */
export async function addProgramLines(tenantId: string, m: MonthInfo, currencyId: string, all: ProgramLine[]): Promise<string[]> {
  if (!all.length) return []
  // A decision already charged to its programme for this month (on a non-void programme invoice,
  // e.g. the family invoice was voided and the month re-run) is not charged again.
  const billed = await BillingRepository.linesBySubsidy(tenantId, [...new Set(all.map((i) => i.line.kid_subsidy_id!))])
  const billedInvoices = await BillingRepository.invoices(tenantId, { ids: [...new Set(billed.map((l) => l.billing_id))] })
  const charged = new Set(billed
    .filter((l) => billedInvoices.some((i) => i.id === l.billing_id && i.payer_type === "subsidy_program" && i.status !== "void" && i.period_start === m.start))
    .map((l) => l.kid_subsidy_id))
  const items = all.filter((i) => !charged.has(i.line.kid_subsidy_id!))
  if (!items.length) return []
  const ctx = await billingContext(tenantId)
  const byProgram = new Map<string, DraftLine[]>()
  for (const i of items) byProgram.set(i.program_id, [...(byProgram.get(i.program_id) ?? []), i.line])
  const ids: string[] = []
  for (const [programId, lines] of byProgram) {
    let draft = await BillingRepository.programDraft(tenantId, programId, m.start)
    if (!draft) {
      const t = totalsFor(lines, ctx.settings.vat)
      try {
        const inv = await BillingRepository.insertDraft({
          tenant_id: tenantId, family_id: null, payer_type: "subsidy_program", payer_id: programId, currency_id: currencyId,
          period_start: m.start, period_end: m.end, due_date: null, subtotal_minor: t.subtotal_minor, total_minor: t.total_minor,
        }, lines)
        ids.push(inv.id)
        continue
      } catch (e) {
        if (!(e instanceof DuplicatePeriodError)) throw e
        draft = await BillingRepository.programDraft(tenantId, programId, m.start) // created meanwhile
        if (!draft) throw e
      }
    }
    const existing = await BillingRepository.lines(tenantId, [draft.id])
    for (const [i, l] of lines.entries()) await BillingRepository.addLine(tenantId, draft.id, l, existing.length + i)
    const t = totalsFor([...existing, ...lines], ctx.settings.vat)
    await BillingRepository.updateInvoice(tenantId, draft.id, { subtotal_minor: t.subtotal_minor, total_minor: t.total_minor }, { status: ["draft"] })
    ids.push(draft.id)
  }
  return ids
}

export const BillingRunService = {
  async preview(tenantId: string, month: string): Promise<RunPreview> {
    const { drafts, currency, invoiced } = await compute(tenantId, month)
    const families = drafts.map((d) => ({ ...d, already_invoiced: invoiced.get(d.family_id) ?? null }))
    const ready = families.filter((f) => f.billable && !f.already_invoiced)
    const programs = new Map<string, { program_id: string; program_name: string; children: number; total_minor: number }>()
    for (const f of ready) for (const k of f.subsidies) for (const i of k.items) {
      const p = programs.get(i.program_id) ?? { program_id: i.program_id, program_name: i.program_name, children: 0, total_minor: 0 }
      p.children += 1
      p.total_minor += i.subsidy_minor
      programs.set(i.program_id, p)
    }
    return {
      month, label: monthInfo(month).label, currency: currency.code, families, programs: [...programs.values()],
      totals: {
        families: families.length, billable: ready.length,
        total_minor: ready.reduce((s, f) => s + f.total_minor, 0),
        warnings: families.reduce((s, f) => s + f.warnings.length, 0),
      },
    }
  },

  /** Creates the drafts for the chosen families (skips families already invoiced or not billable). */
  async confirm(v: Viewer, month: string, familyIds: string[]): Promise<{ created: string[]; skipped: { family_id: string; reason: string }[]; program_invoices: string[] }> {
    const m = monthInfo(month)
    const { drafts, currency, invoiced } = await compute(v.tenantId, month)
    const wanted = new Set(familyIds)
    const created: string[] = []
    const skipped: { family_id: string; reason: string }[] = []
    const forPrograms: ProgramLine[] = []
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
        forPrograms.push(...programLines(d, inv.id, m))
      } catch (e) {
        if (e instanceof DuplicatePeriodError) skipped.push({ family_id: d.family_id, reason: e.message })
        else throw e
      }
    }
    for (const id of familyIds) if (!drafts.some((d) => d.family_id === id)) skipped.push({ family_id: id, reason: "No bookings this month" })
    const program_invoices = await addProgramLines(v.tenantId, m, currency.id, forPrograms)
    return { created, skipped, program_invoices }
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
