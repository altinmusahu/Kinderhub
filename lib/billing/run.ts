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

import type { DayUnits } from "@/lib/bookings"
import { ageInMonthsOn } from "@/lib/ratio-engine"
import { bookedDates, fullMonthUnits, monthInfo, previousMonth, unitsOf, type MonthInfo, type RunBooking, type RunClass } from "./calendar"
import { lineAmount, percentOf, roundQuantity, sumMinor } from "./money"
import type { BillingRules } from "./settings"
import { kidSubsidies, type KidSubsidySummary, type RunSubsidy } from "./subsidy"

export { bookedDates, monthInfo, previousMonth }
export type { MonthInfo, RunBooking, RunClass }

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


export type RunKid = { id: string; name: string; date_of_birth: string | null }
export type RunContract = { booking_id: string; monthly_fee_minor: number; currency_id: string | null }

export type DraftLine = {
  kid_id: string | null
  booking_id: string | null
  description: string
  quantity: number
  unit_price_minor: number
  amount_minor: number
  line_type: LineType
  /** 'subsidy' lines: the decision they come from (parent invoice and programme invoice). */
  kid_subsidy_id?: string | null
  /** Programme invoice lines: the family invoice that carries the matching deduction. */
  source_billing_id?: string | null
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
  /** Children with a subsidy deducted: care total = parent share + subsidies (exact). */
  subsidies: KidSubsidySummary[]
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
  /** The family's children's subsidy decisions overlapping the month (any status). */
  subsidies?: RunSubsidy[]
  currency_code?: string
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

  // Subsidies, after the discounts: capped at each child's care total (lib/billing/subsidy.ts).
  const subsidies: KidSubsidySummary[] = []
  if (input.subsidies?.length) {
    for (const kid of input.kids) {
      const own = bookings.filter((b) => b.kid_id === kid.id)
      if (!own.length) continue
      const careTotal = sumMinor(lines.filter((l) => l.kid_id === kid.id && (l.line_type === "tuition" || l.line_type === "discount")).map((l) => l.amount_minor))
      const r = kidSubsidies({
        month: m, kid: { id: kid.id, name: kid.name }, units: input.units, currency_id: input.currency_id, currency_code: input.currency_code,
        care_total_minor: careTotal, subsidies: input.subsidies,
        bookings: own.map((b) => {
          const t = lines.filter((l) => l.line_type === "tuition" && l.booking_id === b.id)
          return { booking: b, cls: input.classes.get(b.class_id), tuition_minor: t.length ? sumMinor(t.map((l) => l.amount_minor)) : null }
        }),
      })
      lines.push(...r.lines)
      warnings.push(...r.warnings)
      if (r.summary) subsidies.push(r.summary)
    }
  }

  const subtotal = sumMinor(lines.map((l) => l.amount_minor))
  const vat = input.vat.enabled && subtotal > 0 ? percentOf(subtotal, input.vat.rate_percent) : 0
  // Fully subsidised (parent share 0) still gets an invoice: it carries the deduction that the
  // programme's invoice mirrors, and is issued as a statement with nothing to pay.
  const hasSubsidy = lines.some((l) => l.line_type === "subsidy")
  const billable = subtotal > 0 || (subtotal === 0 && hasSubsidy)
  if (subtotal < 0) warnings.push("The credits exceed the charges: no invoice (enter the credit by hand)")
  if (subtotal === 0 && lines.length && !hasSubsidy) warnings.push("The total is 0: no invoice")
  if (!lines.length && !warnings.length) warnings.push("Nothing booked this month")
  return { family_id: input.family.id, family_name: input.family.name, lines, subtotal_minor: subtotal, vat_minor: vat, total_minor: subtotal + vat, warnings, billable, subsidies }
}
