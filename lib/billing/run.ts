// The monthly invoice run, as a pure function: one draft invoice per family for a calendar month,
// from the children's weekday bookings (kid_bookings). Used for the preview AND for creating the
// drafts, so what is confirmed is exactly what was previewed.
//
// Price of a booking, first that applies:
//   1. the signed contract's monthly fee (contracts.monthly_fee_minor) for that booking;
//   2. the tariff whose name is the family's plan label (families.plan);
//   3. the most specific tariff that fits (location, age band), valid on the 1st of the month.
// Pro rata: a booking that starts / ends within the month pays the share of the month's booked
// day units it covers (opening weekdays of the class × the booked day values).

import { scheduleWeekdays, type BookingDayValue, type DayUnits, type Weekday } from "@/lib/bookings"
import { ageInMonthsOn } from "@/lib/ratio-engine"
import { addDays, weekdayOf } from "@/lib/zurich-time"
import { lineAmount, percentOf, roundQuantity, sumMinor } from "./money"
import type { BillingRules } from "./settings"

export const LINE_TYPES = ["tuition", "meal", "extra", "discount", "subsidy", "fee"] as const
export type LineType = typeof LINE_TYPES[number]
export const LINE_TYPE_LABELS: Record<LineType, string> = {
  tuition: "Care", meal: "Meals", extra: "Extra", discount: "Discount", subsidy: "Subsidy", fee: "Fee",
}

export const TARIFF_UNITS = ["day", "half_day", "percentage_month"] as const
export type TariffUnit = typeof TARIFF_UNITS[number]
export const TARIFF_UNIT_LABELS: Record<TariffUnit, string> = {
  day: "per day", half_day: "per half day", percentage_month: "per month at 100 % (scaled by care %)",
}

export type AgeBand = { min_months: number; max_months: number | null }
export type IncomeBand = { label: string; max_income_minor: number | null; price_minor: number }

export type RunTariff = {
  id: string
  name: string
  unit: TariffUnit
  price_minor: number
  currency_id: string
  valid_from: string
  valid_until: string | null
  location_id: string | null
  age_band: AgeBand | null
  income_bands: IncomeBand[] | null
}

export type RunBooking = {
  id: string
  kid_id: string
  class_id: string
  valid_from: string
  valid_until: string | null
  days: Partial<Record<Weekday, BookingDayValue>>
  care_percentage: number
}

export type RunKid = { id: string; name: string; date_of_birth: string | null }
export type RunClass = { id: string; location_id: string | null; schedule: Record<string, unknown> | null }
export type RunContract = { booking_id: string; monthly_fee_minor: number; currency_id: string | null }

export type DraftLine = {
  kid_id: string | null
  booking_id: string | null
  description: string
  quantity: number
  unit_price_minor: number
  amount_minor: number
  line_type: LineType
}

export type FamilyDraft = {
  family_id: string
  family_name: string
  lines: DraftLine[]
  subtotal_minor: number
  vat_minor: number
  total_minor: number
  warnings: string[]
  /** false when the invoice can't be created (nothing to bill, or a negative total). */
  billable: boolean
}

export type MonthInfo = { month: string; start: string; end: string; label: string }

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

export function monthInfo(month: string): MonthInfo {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Use YYYY-MM")
  const [y, m] = month.split("-").map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { month, start: `${month}-01`, end: `${month}-${String(last).padStart(2, "0")}`, label: `${MONTHS[m - 1]} ${y}` }
}

export function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`
}

function datesBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d)
  return out
}

/** Day units of a booked day value (full 1, half 0.5 by default; booking.day_units). */
function unitsOf(v: BookingDayValue | undefined, units: DayUnits): number {
  return v === "full" ? units.full : v === "half_am" ? units.half_am : v === "half_pm" ? units.half_pm : 0
}

/** The booking's day value on each date of [from, to] the class is open and the booking covers. */
export function bookedDates(b: RunBooking, cls: RunClass | undefined, from: string, to: string): { date: string; value: BookingDayValue }[] {
  const open = new Set(scheduleWeekdays(cls?.schedule ?? null))
  const start = b.valid_from > from ? b.valid_from : from
  const end = b.valid_until && b.valid_until < to ? b.valid_until : to
  if (start > end) return []
  return datesBetween(start, end)
    .map((date) => ({ date, value: (b.days[weekdayOf(date) as Weekday] ?? "none") as BookingDayValue }))
    .filter((d) => d.value !== "none" && open.has(weekdayOf(d.date) as Weekday))
}

/** Booked day units in the month if the booking covered all of it (the pro-rata denominator). */
function fullMonthUnits(b: RunBooking, cls: RunClass | undefined, m: MonthInfo, units: DayUnits): number {
  return bookedDates({ ...b, valid_from: m.start, valid_until: m.end }, cls, m.start, m.end).reduce((s, d) => s + unitsOf(d.value, units), 0)
}

export function chooseTariff(
  tariffs: RunTariff[],
  ctx: { plan: string | null; location_id: string | null; age_months: number | null; date: string; currency_id: string },
): { tariff: RunTariff | null; via: "plan" | "match" | null } {
  const fits = tariffs.filter((t) =>
    t.currency_id === ctx.currency_id &&
    t.valid_from <= ctx.date && (t.valid_until === null || t.valid_until >= ctx.date) &&
    (t.location_id === null || t.location_id === ctx.location_id) &&
    (t.age_band === null || (ctx.age_months !== null && ctx.age_months >= t.age_band.min_months &&
      (t.age_band.max_months === null || ctx.age_months <= t.age_band.max_months))))
  const score = (t: RunTariff) => (t.location_id ? 2 : 0) + (t.age_band ? 1 : 0)
  const best = (list: RunTariff[]) =>
    [...list].sort((a, b) => score(b) - score(a) || b.valid_from.localeCompare(a.valid_from) || a.name.localeCompare(b.name))[0] ?? null
  const plan = ctx.plan?.trim().toLowerCase()
  if (plan) {
    const named = best(fits.filter((t) => t.name.trim().toLowerCase() === plan))
    if (named) return { tariff: named, via: "plan" }
  }
  const any = best(fits)
  return { tariff: any, via: any ? "match" : null }
}

type PriceCtx = {
  family: { plan: string | null }
  kid: RunKid
  cls: RunClass | undefined
  contracts: Map<string, RunContract>
  tariffs: RunTariff[]
  currency_id: string
  units: DayUnits
}

/** Tuition of one booking for one month (or null + why). */
function priceBooking(b: RunBooking, m: MonthInfo, ctx: PriceCtx): { line: DraftLine | null; warnings: string[]; perUnit: number } {
  const warnings: string[] = []
  const booked = bookedDates(b, ctx.cls, m.start, m.end)
  const covered = booked.reduce((s, d) => s + unitsOf(d.value, ctx.units), 0)
  const full = fullMonthUnits(b, ctx.cls, m, ctx.units)
  if (covered === 0 || full === 0) return { line: null, warnings, perUnit: 0 }
  const fraction = covered / full
  const partial = covered < full
  const pro = partial ? ` (${Math.round(fraction * 100)} % of the month)` : ""

  const contract = ctx.contracts.get(b.id)
  if (contract && (contract.currency_id === null || contract.currency_id === ctx.currency_id)) {
    const quantity = roundQuantity(fraction)
    return {
      line: {
        kid_id: b.kid_id, booking_id: b.id, line_type: "tuition", quantity, unit_price_minor: contract.monthly_fee_minor,
        amount_minor: lineAmount(quantity, contract.monthly_fee_minor),
        description: `${ctx.kid.name}: care ${m.label}, ${b.care_percentage} % per contract${pro}`,
      },
      warnings,
      perUnit: contract.monthly_fee_minor / full,
    }
  }
  if (contract) warnings.push(`${ctx.kid.name}: the contract fee is in another currency; the tariff was used`)

  const { tariff, via } = chooseTariff(ctx.tariffs, {
    plan: ctx.family.plan, location_id: ctx.cls?.location_id ?? null, age_months: ageInMonthsOn(ctx.kid.date_of_birth, m.start),
    date: m.start, currency_id: ctx.currency_id,
  })
  if (!tariff) {
    warnings.push(`${ctx.kid.name}: no tariff fits (plan “${ctx.family.plan ?? "—"}”)`)
    return { line: null, warnings, perUnit: 0 }
  }
  if (via === "match" && ctx.family.plan) warnings.push(`${ctx.kid.name}: no tariff named “${ctx.family.plan}”; used “${tariff.name}”`)
  if (tariff.price_minor === 0) warnings.push(`Tariff “${tariff.name}” has no price yet`)
  if (tariff.income_bands?.length) warnings.push(`Tariff “${tariff.name}” has income bands; the base price was used`)

  let quantity: number
  let what: string
  if (tariff.unit === "percentage_month") {
    quantity = roundQuantity((b.care_percentage / 100) * fraction)
    what = `care ${m.label}, ${b.care_percentage} %`
  } else if (tariff.unit === "day") {
    quantity = roundQuantity(covered)
    what = `${quantity} care days ${m.label}`
  } else {
    quantity = roundQuantity(covered * 2)
    what = `${quantity} half days ${m.label}`
  }
  const amount = lineAmount(quantity, tariff.price_minor)
  return {
    line: {
      kid_id: b.kid_id, booking_id: b.id, line_type: "tuition", quantity, unit_price_minor: tariff.price_minor, amount_minor: amount,
      description: `${ctx.kid.name}: ${what} (${tariff.name})${tariff.unit === "percentage_month" ? pro : ""}`,
    },
    warnings,
    perUnit: tariff.unit === "percentage_month" ? (tariff.price_minor * (b.care_percentage / 100)) / full : tariff.unit === "day" ? tariff.price_minor : tariff.price_minor * 2,
  }
}

/** Booked dates of [from, to] in runs of at least `min` consecutive booked days, all absent. */
export function longAbsenceDates(booked: { date: string }[], absent: Set<string>, min: number): string[] {
  const out: string[] = []
  let run: string[] = []
  const flush = () => { if (run.length >= min) out.push(...run); run = [] }
  for (const d of booked) {
    if (absent.has(d.date)) run.push(d.date)
    else flush()
  }
  flush()
  return out
}

export type FamilyRunInput = {
  family: { id: string; name: string; plan: string | null }
  kids: RunKid[]
  bookings: RunBooking[]
  classes: Map<string, RunClass>
  contracts: Map<string, RunContract>
  tariffs: RunTariff[]
  /** kid_id → dates marked absent (previous month), for the absence credit. */
  absences: Map<string, Set<string>>
  month: string
  currency_id: string
  rules: BillingRules
  units: DayUnits
  vat: { enabled: boolean; rate_percent: number }
}

export function draftFamilyInvoice(input: FamilyRunInput): FamilyDraft {
  const m = monthInfo(input.month)
  const prev = monthInfo(previousMonth(input.month))
  const warnings: string[] = []
  const lines: DraftLine[] = []
  const kidsById = new Map(input.kids.map((k) => [k.id, k]))
  const tuitionByKid = new Map<string, number>()

  const bookings = [...input.bookings].sort((a, b) =>
    (kidsById.get(a.kid_id)?.name ?? "").localeCompare(kidsById.get(b.kid_id)?.name ?? "") || a.valid_from.localeCompare(b.valid_from))

  for (const b of bookings) {
    const kid = kidsById.get(b.kid_id)
    if (!kid) continue
    const ctx: PriceCtx = { family: input.family, kid, cls: input.classes.get(b.class_id), contracts: input.contracts, tariffs: input.tariffs, currency_id: input.currency_id, units: input.units }
    const { line, warnings: w } = priceBooking(b, m, ctx)
    warnings.push(...w)
    if (line) {
      lines.push(line)
      tuitionByKid.set(kid.id, (tuitionByKid.get(kid.id) ?? 0) + line.amount_minor)
    }

    // Meals on booked days of the chosen kinds.
    const meal = input.rules.meals
    if (meal.price_per_day_minor > 0 && meal.on.length) {
      const n = bookedDates(b, ctx.cls, m.start, m.end).filter((d) => (meal.on as string[]).includes(d.value)).length
      if (n > 0) lines.push({ kid_id: kid.id, booking_id: b.id, line_type: "meal", quantity: n, unit_price_minor: meal.price_per_day_minor, amount_minor: lineAmount(n, meal.price_per_day_minor), description: `${kid.name}: ${n} meals ${m.label}` })
    }

    // Credit for long absences in the previous month.
    const abs = input.rules.absence
    if (abs.enabled && abs.credit_percent > 0) {
      const prevBooked = bookedDates(b, ctx.cls, prev.start, prev.end)
      const days = longAbsenceDates(prevBooked, input.absences.get(kid.id) ?? new Set(), abs.min_consecutive_days)
      if (days.length) {
        const { perUnit } = priceBooking(b, prev, { ...ctx })
        const unitsAbsent = prevBooked.filter((d) => days.includes(d.date)).reduce((s, d) => s + unitsOf(d.value, input.units), 0)
        const credit = Math.round(perUnit * unitsAbsent * (abs.credit_percent / 100))
        if (credit > 0) {
          lines.push({ kid_id: kid.id, booking_id: b.id, line_type: "discount", quantity: 1, unit_price_minor: -credit, amount_minor: -credit,
            description: `${kid.name}: absence credit ${prev.label}, ${days.length} days at ${abs.credit_percent} %` })
        }
      }
    }
  }

  // Sibling discount: children ordered by tuition (highest first); 2nd and further children.
  const sib = input.rules.sibling_discount
  if (sib.enabled) {
    const ranked = [...tuitionByKid].filter(([, t]) => t > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    ranked.slice(1).forEach(([kidId, tuition], i) => {
      const pct = i === 0 ? sib.second_child_percent : sib.third_plus_percent
      const d = percentOf(tuition, pct)
      if (d > 0) {
        lines.push({ kid_id: kidId, booking_id: null, line_type: "discount", quantity: 1, unit_price_minor: -d, amount_minor: -d,
          description: `${kidsById.get(kidId)?.name ?? ""}: sibling discount ${pct} %` })
      }
    })
  }

  const subtotal = sumMinor(lines.map((l) => l.amount_minor))
  const vat = input.vat.enabled && subtotal > 0 ? percentOf(subtotal, input.vat.rate_percent) : 0
  const billable = subtotal > 0
  if (subtotal < 0) warnings.push("The credits exceed the charges: no invoice (enter the credit by hand)")
  if (subtotal === 0 && lines.length) warnings.push("The total is 0: no invoice")
  if (!lines.length && !warnings.length) warnings.push("Nothing booked this month")
  return { family_id: input.family.id, family_name: input.family.name, lines, subtotal_minor: subtotal, vat_minor: vat, total_minor: subtotal + vat, warnings, billable }
}
