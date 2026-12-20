import { formatDate } from "@/components/ui/helper"
import { sendEmail } from "@/lib/email"
import { localToday } from "@/lib/zurich-time"
import { journalCsv, type JournalRow } from "@/lib/billing/csv"
import { nextReminderLevel } from "@/lib/billing/dunning"
import { formatMinor, sumMinor } from "@/lib/billing/money"
import { isValidQrReference } from "@/lib/billing/reference"
import { fillTemplate } from "@/lib/billing/settings"
import { derivedStatus, openMinor } from "@/lib/billing/status"
import { NotificationsService } from "../notifications/notifications.service"
import { TenantSettingsService } from "../tenant_settings/tenant_settings.service"
import { BillingRepository } from "./billing.repository"
import { billingContext, type BillingContext } from "./billing.service"
import type { Invoice } from "./billing.types"

const spacedRef = (r: string) => (isValidQrReference(r) ? `${r.slice(0, 2)} ${r.slice(2).replace(/(\d{5})/g, "$1 ").trim()}` : r.replace(/(.{4})/g, "$1 ").trim())
const spacedIban = (i: string) => i.replace(/(.{4})/g, "$1 ").trim()

export type DunningDayResult = { tenants: number; overdue_marked: number; reminders: number; emails: number; digests: number }

async function remindOne(tenantId: string, inv: Invoice, level: number, ctx: BillingContext, today: string, now: Date, familyName: string): Promise<{ sent: boolean; emails: number }> {
  const cfg = ctx.dunning.levels[level - 1]
  // Claim the level first (conditional on the level we read): a second run can't send it again.
  const claimed = await BillingRepository.updateInvoice(tenantId, inv.id, { reminder_level: level, last_reminder_at: now.toISOString() },
    { reminder_level: inv.reminder_level, status: ["issued", "partially_paid", "overdue"] })
  if (!claimed) return { sent: false, emails: 0 }

  let current = claimed
  if (cfg.fee_minor > 0) {
    const lines = await BillingRepository.lines(tenantId, [inv.id])
    await BillingRepository.addLine(tenantId, inv.id, {
      kid_id: null, booking_id: null, line_type: "fee", quantity: 1, unit_price_minor: cfg.fee_minor, amount_minor: cfg.fee_minor,
      description: `Reminder fee (level ${level})`,
    }, lines.length)
    current = (await BillingRepository.updateInvoice(tenantId, inv.id, {
      subtotal_minor: claimed.subtotal_minor + cfg.fee_minor, total_minor: claimed.total_minor + cfg.fee_minor,
      status: derivedStatus({ ...claimed, total_minor: claimed.total_minor + cfg.fee_minor }, today),
    })) ?? claimed
  }

  const currency = ctx.currencies.find((c) => c.id === inv.currency_id)?.currency ?? "CHF"
  const ref = current.qr_reference ?? ""
  const account = ref && isValidQrReference(ref) ? ctx.settings.qr_iban : ctx.settings.iban
  const values = {
    family: familyName, invoice_number: current.invoice_number ?? "", open_amount: formatMinor(openMinor(current), currency),
    due_date: current.due_date ? formatDate(current.due_date) : "", fee: formatMinor(cfg.fee_minor, currency),
    iban: account ? spacedIban(account) : "", reference: ref ? spacedRef(ref) : "", creditor: ctx.creditor?.name ?? "",
  }
  const parents = inv.family_id ? await BillingRepository.parents(tenantId, [inv.family_id]) : []
  let emails = 0
  for (const p of parents.filter((x) => x.email)) {
    const r = await sendEmail({ tenantId, to: p.email!, subject: fillTemplate(cfg.subject, values), text: fillTemplate(cfg.body, values) })
    if (r.sent) emails++
  }
  return { sent: true, emails }
}

async function runTenant(tenantId: string, now: Date): Promise<Omit<DunningDayResult, "tenants">> {
  const today = localToday(now)
  const ctx = await billingContext(tenantId)
  const invoices = (await BillingRepository.invoices(tenantId, { statuses: ["issued", "partially_paid", "overdue"] }))
    .filter((i) => i.due_date && i.due_date < today)
  const names = new Map((await BillingRepository.families(tenantId, [...new Set(invoices.map((i) => i.family_id).filter((x): x is string => !!x))])).map((f) => [f.id, f.name]))
  let overdue = 0
  const sentByLevel = [0, 0, 0]
  let emails = 0
  for (const inv of invoices) {
    let cur = inv
    const status = derivedStatus(inv, today)
    if (status !== inv.status) {
      cur = (await BillingRepository.updateInvoice(tenantId, inv.id, { status }, { status: [inv.status] })) ?? inv
      if (status === "overdue") overdue++
    }
    if (!ctx.dunning.enabled || !cur.family_id) continue
    const level = nextReminderLevel({ due_date: cur.due_date, reminder_level: cur.reminder_level, open_minor: openMinor(cur) }, ctx.dunning.levels, today,
      cur.last_reminder_at ? localToday(new Date(cur.last_reminder_at)) : null)
    if (!level) continue
    const r = await remindOne(tenantId, cur, level, ctx, today, now, names.get(cur.family_id) ?? "")
    if (r.sent) { sentByLevel[level - 1]++; emails += r.emails }
  }
  let digests = 0
  const total = sumMinor(sentByLevel)
  if (total > 0) {
    for (const roleId of await BillingRepository.billingRoles(tenantId)) {
      const done = await NotificationsService.createOnce({
        tenantId, recipient: { roleId }, type: "billing_reminders",
        title: `Payment reminders: ${total} sent today`,
        body: `Level 1: ${sentByLevel[0]} · Level 2: ${sentByLevel[1]} · Level 3: ${sentByLevel[2]}. Open Billing for the overdue invoices.`,
        email: true,
      }, `billing_reminders:${today}:${roleId}`)
      if (done) digests++
    }
  }
  return { overdue_marked: overdue, reminders: total, emails, digests }
}

export const BillingDunningService = {
  /**
   * Daily (cron): marks invoices past their due date overdue and, when dunning is on, sends the
   * next reminder level by email to the family's parents (fee added as an invoice line), plus a
   * digest to the billing roles. Idempotent: levels are claimed with a conditional update.
   */
  async runDaily(now = new Date()): Promise<DunningDayResult> {
    const out: DunningDayResult = { tenants: 0, overdue_marked: 0, reminders: 0, emails: 0, digests: 0 }
    for (const tenantId of await BillingRepository.tenantIds()) {
      try {
        const r = await runTenant(tenantId, now)
        out.tenants++
        out.overdue_marked += r.overdue_marked
        out.reminders += r.reminders
        out.emails += r.emails
        out.digests += r.digests
      } catch (e) {
        console.error(`[billing] dunning, tenant ${tenantId}`, e)
      }
    }
    return out
  },
}

export const BillingExportService = {
  /**
   * Journal for [from, to]: issued invoices (revenue / fees / VAT against receivables), voided
   * invoices reversed, payments booked on an invoice or a family (bank against receivables).
   * Unmatched bank payments are left out until they are matched.
   */
  async journal(tenantId: string, from: string, to: string): Promise<{ csv: string; rows: number }> {
    const ctx = await billingContext(tenantId)
    const acc = (await TenantSettingsService.get(tenantId, "billing")).accounting
    const invoices = (await BillingRepository.invoices(tenantId, { statuses: ["issued", "partially_paid", "paid", "overdue", "void"], limit: 100_000 }))
    const lines = await BillingRepository.lines(tenantId, invoices.map((i) => i.id))
    const payments = (await BillingRepository.payments(tenantId, { from, to, limit: 100_000 })).filter((p) => p.billing_id || p.family_id)
    const fams = new Map((await BillingRepository.families(tenantId)).map((f) => [f.id, f.name]))
    const byId = new Map(invoices.map((i) => [i.id, i]))
    const code = (id: string | null) => ctx.currencies.find((c) => c.id === id)?.currency ?? "CHF"
    const rows: JournalRow[] = []

    for (const inv of invoices) {
      const issuedOn = inv.issued_at ? localToday(new Date(inv.issued_at)) : inv.due_date
      if (!issuedOn) continue
      const own = lines.filter((l) => l.billing_id === inv.id)
      const fees = sumMinor(own.filter((l) => l.line_type === "fee").map((l) => l.amount_minor))
      const revenue = inv.subtotal_minor - fees
      const vat = inv.total_minor - inv.subtotal_minor
      const base = { document: inv.invoice_number ?? inv.id, currency: code(inv.currency_id), family: inv.family_id ? fams.get(inv.family_id) ?? "" : "Subsidy programme", reference: inv.qr_reference ?? "" }
      const period = inv.period_start ? ` ${inv.period_start.slice(0, 7)}` : ""
      const parts: [JournalRow["type"], string, number][] = [["invoice", acc.revenue_account, revenue], ["fee", acc.fees_account, fees], ["vat", acc.vat_account, vat]]
      if (issuedOn >= from && issuedOn <= to) {
        for (const [type, account, amount] of parts) {
          if (amount !== 0) rows.push({ ...base, date: issuedOn, type, description: `Invoice ${base.document}${period}`, debit_account: acc.receivables_account, credit_account: account, amount_minor: amount })
        }
      }
      const voidOn = inv.status === "void" ? localToday(new Date(inv.updated_at)) : null
      if (voidOn && voidOn >= from && voidOn <= to) {
        for (const [, account, amount] of parts) {
          if (amount !== 0) rows.push({ ...base, date: voidOn, type: "void", description: `Void invoice ${base.document}`, debit_account: account, credit_account: acc.receivables_account, amount_minor: amount })
        }
      }
    }
    for (const p of payments) {
      const inv = p.billing_id ? byId.get(p.billing_id) : undefined
      rows.push({
        date: p.paid_at, document: inv?.invoice_number ?? `payment ${p.id.slice(0, 8)}`, type: "payment",
        description: inv ? `Payment invoice ${inv.invoice_number}` : "Payment (credit on account)",
        debit_account: acc.bank_account, credit_account: acc.receivables_account, amount_minor: p.amount_minor, currency: code(p.currency_id),
        family: p.family_id ? fams.get(p.family_id) ?? "" : "", reference: p.bank_reference ?? "",
      })
    }
    rows.sort((a, b) => a.date.localeCompare(b.date) || a.document.localeCompare(b.document))
    return { csv: journalCsv(rows), rows: rows.length }
  },
}
