// Subsidies in the monthly run (pure). A child's approved subsidy (kid_subsidies) becomes:
//   * a NEGATIVE 'subsidy' line on the parents' invoice, and
//   * the same amount, positive, on the programme's invoice for the month (billing-run.service).
// Both use the one integer computed here, so for every child
//     parent share + subsidies = care total      (exactly, in Rappen).
//
// ROUNDING RULE: each subsidy amount (one child × one decision × one month) is computed exactly
// from its inputs with integer arithmetic and rounded ONCE, half away from zero, to 1 Rappen
// (no 5-Rappen rounding: invoices are paid by bank transfer). Then it is capped (below). The
// parent share is the difference, so it needs no rounding of its own.
//   fixed_month: amount × (booked day units in the decision's period ÷ booked day units of a full
//                month), per booking, summed, at most 1 (a full month).
//   per_day:     amount × booked day units in the decision's period (a half day = 0.5 by default).
//   percentage:  percent × the care fee of the booked day units in the decision's period.
// CAP: a child's subsidies never exceed the child's care total on this invoice (care lines minus
// the child's discounts; meals are not subsidised): parent share ≥ 0.
// VAT (off by default, childcare is exempt) is added per invoice on its own subtotal.

import type { DayUnits } from "@/lib/bookings"
import { bookedDates, fullMonthUnits, unitsOf, type MonthInfo, type RunBooking, type RunClass } from "./calendar"
import { formatMinor, roundRatio } from "./money"

export const CANTONS = ["AG", "AI", "AR", "BE", "BL", "BS", "FR", "GE", "GL", "GR", "JU", "LU", "NE", "NW", "OW", "SG", "SH", "SO", "SZ", "TG", "TI", "UR", "VD", "VS", "ZG", "ZH"] as const

export const SUBSIDY_AMOUNT_TYPES = ["fixed_month", "per_day", "percentage"] as const
export type SubsidyAmountType = typeof SUBSIDY_AMOUNT_TYPES[number]
export const SUBSIDY_AMOUNT_TYPE_LABELS: Record<SubsidyAmountType, string> = {
  fixed_month: "Fixed per month", per_day: "Per booked day", percentage: "Percentage of the fee",
}
export const SUBSIDY_STATUSES = ["pending", "approved", "ended"] as const
export type SubsidyStatus = typeof SUBSIDY_STATUSES[number]
export const SUBSIDY_STATUS_LABELS: Record<SubsidyStatus, string> = { pending: "Pending", approved: "Approved", ended: "Ended" }

export type RunSubsidy = {
  id: string
  kid_id: string
  program_id: string
  program_name: string
  booking_id: string | null
  valid_from: string
  valid_until: string | null
  amount_type: SubsidyAmountType
  amount_minor: number | null
  currency_id: string | null
  percent: number | null
  reference_number: string | null
  confirmed_care_percentage: number | null
  status: SubsidyStatus
}

export type SubsidyItem = {
  kid_subsidy_id: string
  program_id: string
  program_name: string
  reference_number: string | null
  subsidy_minor: number
  detail: string
  capped: boolean
}

/** Per child on one invoice: care_total_minor = parent_share_minor + Σ items.subsidy_minor. */
export type KidSubsidySummary = {
  kid_id: string
  kid_name: string
  care_total_minor: number
  parent_share_minor: number
  items: SubsidyItem[]
}

export type SubsidyLine = {
  kid_id: string
  booking_id: string | null
  description: string
  quantity: number
  unit_price_minor: number
  amount_minor: number
  line_type: "subsidy"
  kid_subsidy_id: string
}

const B = (n: number) => BigInt(n)
/** Day units as integers (× 10 000), so 0.5 / 0.6 day units stay exact. */
const U = (units: number) => Math.round(units * 10_000)

function sumUnits(dates: { value: Parameters<typeof unitsOf>[0] }[], units: DayUnits): number {
  return dates.reduce((s, d) => s + U(unitsOf(d.value, units)), 0)
}

/** A fraction of bigints, kept small with the gcd. */
type Frac = { n: bigint; d: bigint }
const gcd = (a: bigint, b: bigint): bigint => { a = a < 0 ? -a : a; b = b < 0 ? -b : b; while (b) [a, b] = [b, a % b]; return a || B(1) }
const frac = (n: bigint, d: bigint): Frac => { const g = gcd(n, d); return { n: n / g, d: d / g } }
const add = (x: Frac, y: Frac): Frac => frac(x.n * y.d + y.n * x.d, x.d * y.d)

function overlaps(s: { valid_from: string; valid_until: string | null }, from: string, to: string): boolean {
  return s.valid_from <= to && (s.valid_until === null || s.valid_until >= from)
}

const pct = (n: number) => `${Number(n.toFixed(3))} %`

/** Bookings whose care % differs from the decision's confirmed care %, within [from, to]. */
export function careMismatches(
  s: Pick<RunSubsidy, "booking_id" | "valid_from" | "valid_until" | "confirmed_care_percentage">,
  bookings: Pick<RunBooking, "id" | "valid_from" | "valid_until" | "care_percentage">[],
  from = s.valid_from,
  to = s.valid_until ?? "9999-12-31",
): { booking_id: string; booking_percent: number; confirmed_percent: number }[] {
  if (s.confirmed_care_percentage === null || s.confirmed_care_percentage === undefined) return []
  const confirmed = Number(s.confirmed_care_percentage)
  const winFrom = s.valid_from > from ? s.valid_from : from
  const winTo = s.valid_until && s.valid_until < to ? s.valid_until : to
  return bookings
    .filter((b) => (s.booking_id ? b.id === s.booking_id : true) && overlaps(b, winFrom, winTo))
    .filter((b) => Math.abs(Number(b.care_percentage) - confirmed) > 1e-9)
    .map((b) => ({ booking_id: b.id, booking_percent: Number(b.care_percentage), confirmed_percent: confirmed }))
}

export function mismatchWarning(kidName: string, s: Pick<RunSubsidy, "program_name" | "reference_number">, m: { booking_percent: number; confirmed_percent: number }): string {
  return `${kidName}: booked ${pct(m.booking_percent)} but ${s.program_name}${s.reference_number ? ` (ref ${s.reference_number})` : ""} confirms ${pct(m.confirmed_percent)}`
}

export type KidSubsidyInput = {
  month: MonthInfo
  kid: { id: string; name: string }
  /** The child's bookings billed this month, with their care line (null = not priced). */
  bookings: { booking: RunBooking; cls: RunClass | undefined; tuition_minor: number | null }[]
  /** Care lines + the child's discounts on this invoice (the cap). */
  care_total_minor: number
  subsidies: RunSubsidy[]
  units: DayUnits
  currency_id: string
  currency_code?: string
}

/** The child's subsidy lines for the month, the summary, and warnings. */
export function kidSubsidies(input: KidSubsidyInput): { lines: SubsidyLine[]; summary: KidSubsidySummary | null; warnings: string[] } {
  const { month: m, kid, units } = input
  const warnings: string[] = []
  const lines: SubsidyLine[] = []
  const items: SubsidyItem[] = []
  const cur = input.currency_code ?? "CHF"
  let remaining = Math.max(0, input.care_total_minor)

  const relevant = input.subsidies
    .filter((s) => s.kid_id === kid.id && overlaps(s, m.start, m.end))
    .sort((a, b) => a.valid_from.localeCompare(b.valid_from) || a.id.localeCompare(b.id))

  for (const s of relevant) {
    const ref = s.reference_number ? ` (ref ${s.reference_number})` : ""
    for (const mm of careMismatches(s, input.bookings.map((x) => x.booking), m.start, m.end)) warnings.push(mismatchWarning(kid.name, s, mm))
    if (s.status === "pending") { warnings.push(`${kid.name}: ${s.program_name}${ref} is pending, not deducted`); continue }
    if (s.status !== "approved") continue
    if (s.amount_type !== "percentage" && s.currency_id !== input.currency_id) {
      warnings.push(`${kid.name}: ${s.program_name}${ref} is in another currency, not deducted`)
      continue
    }

    const from = s.valid_from > m.start ? s.valid_from : m.start
    const to = s.valid_until && s.valid_until < m.end ? s.valid_until : m.end
    const covered = input.bookings.filter((x) => (s.booking_id ? x.booking.id === s.booking_id : true))
    if (!covered.length) continue
    if (covered.every((x) => x.tuition_minor === null)) {
      warnings.push(`${kid.name}: ${s.program_name}${ref} not deducted: the care has no price`)
      continue
    }

    let exact: Frac = { n: B(0), d: B(1) }
    let detail = ""
    if (s.amount_type === "fixed_month") {
      let share: Frac = { n: B(0), d: B(1) }
      for (const x of covered) {
        if (x.tuition_minor === null) continue
        const full = U(fullMonthUnits(x.booking, x.cls, m, units))
        if (!full) continue
        share = add(share, frac(B(sumUnits(bookedDates(x.booking, x.cls, from, to), units)), B(full)))
      }
      if (share.n > share.d) share = { n: B(1), d: B(1) }
      exact = frac(B(s.amount_minor!) * share.n, share.d)
      detail = share.n === share.d ? `${formatMinor(s.amount_minor!, cur)} per month` : `${formatMinor(s.amount_minor!, cur)} per month × ${(Number(share.n) / Number(share.d)).toFixed(4)}`
    } else if (s.amount_type === "per_day") {
      let u = 0
      for (const x of covered) if (x.tuition_minor !== null) u += sumUnits(bookedDates(x.booking, x.cls, from, to), units)
      exact = frac(B(s.amount_minor!) * B(u), B(10_000))
      detail = `${u / 10_000} days × ${formatMinor(s.amount_minor!, cur)}`
    } else {
      // Care fee of the units in the period: tuition × (units in period ÷ units billed this month).
      let base: Frac = { n: B(0), d: B(1) }
      for (const x of covered) {
        if (x.tuition_minor === null) continue
        const billed = sumUnits(bookedDates(x.booking, x.cls, m.start, m.end), units)
        if (!billed) continue
        base = add(base, frac(B(x.tuition_minor) * B(sumUnits(bookedDates(x.booking, x.cls, from, to), units)), B(billed)))
      }
      const p = B(Math.round(Number(s.percent) * 1000))
      exact = frac(base.n * p, base.d * B(100_000))
      detail = `${pct(Number(s.percent))} of the care fee`
    }

    const computed = roundRatio(exact.n, exact.d)
    const amount = Math.min(computed, remaining)
    const capped = amount < computed
    if (capped) warnings.push(`${kid.name}: ${s.program_name}${ref} capped at the care total (${formatMinor(computed, cur)} → ${formatMinor(amount, cur)})`)
    if (amount <= 0) continue
    remaining -= amount
    const booking_id = s.booking_id ?? (covered.length === 1 ? covered[0].booking.id : null)
    lines.push({
      kid_id: kid.id, booking_id, line_type: "subsidy", quantity: 1, unit_price_minor: -amount, amount_minor: -amount, kid_subsidy_id: s.id,
      description: `${kid.name}: ${s.program_name}${ref}, ${m.label}: ${detail}`,
    })
    items.push({ kid_subsidy_id: s.id, program_id: s.program_id, program_name: s.program_name, reference_number: s.reference_number, subsidy_minor: amount, detail, capped })
  }

  const total = Math.max(0, input.care_total_minor)
  const subsidised = items.reduce((a, i) => a + i.subsidy_minor, 0)
  const summary = items.length
    ? { kid_id: kid.id, kid_name: kid.name, care_total_minor: total, parent_share_minor: total - subsidised, items }
    : null
  return { lines, summary, warnings }
}
