// Place confirmation (Platzbestätigung) per child and booking: what a voucher portal such as kiBon
// asks the Kita to confirm — days, care %, monthly fee, meals, start / end — as values and as a
// text block to copy. Pure; uses the same price rules as the monthly run.
//
// Monthly fee for a "normal" month:
//   contract fee         → the contract's monthly fee;
//   percentage_month     → tariff price × care %;
//   day / half_day       → average month: booked day units per week × 52 / 12 × price.
// Each rounded once, half away from zero, to 1 Rappen.

import { WEEKDAYS, scheduleWeekdays, type BookingDayValue, type DayUnits, type Weekday } from "@/lib/bookings"
import { ageInMonthsOn } from "@/lib/ratio-engine"
import { unitsOf, type RunBooking, type RunClass } from "./calendar"
import { minorToDecimalString, roundRatio } from "./money"
import { chooseTariff, type RunContract, type RunTariff } from "./run"
import type { BillingRules } from "./settings"
import { careMismatches, mismatchWarning, type RunSubsidy } from "./subsidy"

export type PlaceConfirmation = {
  booking_id: string
  booking_status: string
  class_name: string
  start: string
  end: string | null
  days: { weekday: Weekday; value: BookingDayValue }[]
  days_per_week: number
  care_percentage: number
  monthly_fee_minor: number | null
  fee_basis: string
  meals_per_week: number
  meal_price_minor: number
  meals_per_month: number
  subsidies: { program_name: string; reference_number: string | null; confirmed_care_percentage: number | null; status: string }[]
  warnings: string[]
  /** Plain text, values as the portal expects them (DD/MM/YYYY, decimal amounts). */
  text: string
}

const SHORT: Record<Weekday, string> = { Monday: "Mon", Tuesday: "Tue", Wednesday: "Wed", Thursday: "Thu", Friday: "Fri", Saturday: "Sat", Sunday: "Sun" }
const VALUE: Record<BookingDayValue, string> = { full: "full day", half_am: "morning", half_pm: "afternoon", none: "—" }
const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`
const chf = (minor: number, code: string) => `${code} ${minorToDecimalString(minor)}`
const B = (n: number) => BigInt(n)

export function placeConfirmation(input: {
  kid: { name: string; date_of_birth: string | null }
  booking: RunBooking & { status: string }
  cls: (RunClass & { name: string }) | undefined
  contract: RunContract | undefined
  tariffs: RunTariff[]
  plan: string | null
  currency_id: string
  currency_code: string
  units: DayUnits
  meals: BillingRules["meals"]
  subsidies: RunSubsidy[]
  /** Price date: the later of today and the booking's start. */
  today: string
}): PlaceConfirmation {
  const { booking: b, units } = input
  const open = new Set(scheduleWeekdays(input.cls?.schedule ?? null))
  const days = WEEKDAYS.filter((d) => open.has(d) && (b.days[d] ?? "none") !== "none").map((d) => ({ weekday: d, value: b.days[d] as BookingDayValue }))
  const weekUnits = days.reduce((s, d) => s + Math.round(unitsOf(d.value, units) * 10_000), 0) // × 10 000
  const warnings: string[] = []

  let fee: number | null = null
  let basis = ""
  const contract = input.contract && (input.contract.currency_id === null || input.contract.currency_id === input.currency_id) ? input.contract : undefined
  if (contract) {
    fee = contract.monthly_fee_minor
    basis = "contract, fixed per month"
  } else {
    const date = b.valid_from > input.today ? b.valid_from : input.today
    const { tariff } = chooseTariff(input.tariffs, {
      plan: input.plan, location_id: input.cls?.location_id ?? null, age_months: ageInMonthsOn(input.kid.date_of_birth, date), date, currency_id: input.currency_id,
    })
    if (!tariff) {
      warnings.push("No tariff fits: the monthly fee can't be computed")
      basis = "no tariff"
    } else {
      if (tariff.price_minor === 0) warnings.push(`Tariff “${tariff.name}” has no price yet`)
      if (tariff.unit === "percentage_month") {
        fee = roundRatio(B(tariff.price_minor) * B(Math.round(Number(b.care_percentage) * 10)), B(1000))
        basis = `tariff ${tariff.name}: ${chf(tariff.price_minor, input.currency_code)} × ${Number(b.care_percentage)} %`
      } else {
        const perUnit = tariff.unit === "day" ? B(tariff.price_minor) : B(tariff.price_minor) * B(2)
        fee = roundRatio(perUnit * B(weekUnits) * B(52), B(12) * B(10_000))
        basis = `tariff ${tariff.name}, average month: ${weekUnits / 10_000} days/week × 52 / 12 × ${chf(tariff.unit === "day" ? tariff.price_minor : tariff.price_minor * 2, input.currency_code)}`
      }
    }
  }

  const mealDays = input.meals.price_per_day_minor > 0 ? days.filter((d) => (input.meals.on as string[]).includes(d.value)).length : 0
  const mealsPerMonth = Math.round((mealDays * 52 * 10) / 12) / 10

  const own = input.subsidies.filter((s) => s.status !== "ended" && (s.booking_id === null || s.booking_id === b.id) &&
    s.valid_from <= (b.valid_until ?? "9999-12-31") && (s.valid_until === null || s.valid_until >= b.valid_from))
  for (const s of own) for (const mm of careMismatches(s, [b])) warnings.push(mismatchWarning(input.kid.name, s, mm))

  const daysText = days.length ? days.map((d) => `${SHORT[d.weekday]} ${VALUE[d.value]}`).join(", ") : "none"
  const text = [
    `Place confirmation: ${input.kid.name}${input.kid.date_of_birth ? `, born ${dmy(input.kid.date_of_birth)}` : ""}`,
    input.cls ? `Group: ${input.cls.name}` : null,
    `Start: ${dmy(b.valid_from)} · End: ${b.valid_until ? dmy(b.valid_until) : "open"}`,
    `Days: ${daysText} (${weekUnits / 10_000} days per week)`,
    `Care percentage: ${Number(b.care_percentage)} %`,
    `Monthly fee: ${fee === null ? "—" : chf(fee, input.currency_code)} (${basis})`,
    mealDays ? `Meals: ${mealDays} per week at ${chf(input.meals.price_per_day_minor, input.currency_code)} (about ${mealsPerMonth} per month)` : "Meals: none charged",
    ...own.map((s) => `Subsidy: ${s.program_name}${s.reference_number ? `, ref ${s.reference_number}` : ""}${s.confirmed_care_percentage !== null ? `, confirmed ${Number(s.confirmed_care_percentage)} %` : ""} (${s.status})`),
  ].filter(Boolean).join("\n")

  return {
    booking_id: b.id, booking_status: b.status, class_name: input.cls?.name ?? "—", start: b.valid_from, end: b.valid_until,
    days, days_per_week: weekUnits / 10_000, care_percentage: Number(b.care_percentage),
    monthly_fee_minor: fee, fee_basis: basis, meals_per_week: mealDays, meal_price_minor: input.meals.price_per_day_minor, meals_per_month: mealsPerMonth,
    subsidies: own.map((s) => ({ program_name: s.program_name, reference_number: s.reference_number, confirmed_care_percentage: s.confirmed_care_percentage, status: s.status })),
    warnings, text,
  }
}
