// Class age ranges are stored as whole months (classes.min_age_months / max_age_months), both
// inclusive, compared against a child's age in completed months. A "3–5 yr" class is 36–71:
// it admits a child from their 3rd birthday until the day before their 6th.
//
// Pure functions only — imported by both server services and client components.

export type AgeRange = { min_age_months: number | null; max_age_months: number | null }

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/

function parseIsoDate(value: string | Date): { y: number; m: number; d: number } | null {
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return null
    return { y: value.getFullYear(), m: value.getMonth() + 1, d: value.getDate() }
  }
  const match = ISO_DATE.exec(value)
  if (!match) return null
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) }
}

/** Completed months between `dob` and `at` (calendar based, no timezone drift). Null if either date is invalid. */
export function ageInMonthsAt(dob: string | Date, at: string | Date): number | null {
  const b = parseIsoDate(dob)
  const a = parseIsoDate(at)
  if (!b || !a) return null
  let months = (a.y - b.y) * 12 + (a.m - b.m)
  if (a.d < b.d) months -= 1
  return months
}

/** YYYY-MM-DD for a local date, matching how DATE columns are stored. */
export function toIsoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * The date a child's age is checked against when joining a class: the class start date while
 * it is still in the future (the child joins when the class begins), otherwise today.
 */
export function enrollmentReferenceDate(classStartsAt: string | null | undefined, today: Date = new Date()): string {
  const todayIso = toIsoDate(today)
  if (classStartsAt && ISO_DATE.test(classStartsAt) && classStartsAt.slice(0, 10) > todayIso) {
    return classStartsAt.slice(0, 10)
  }
  return todayIso
}

export type AgeFit = "in_range" | "too_young" | "too_old" | "no_range" | "unknown_age"

export function ageFit(ageMonths: number | null, range: AgeRange): AgeFit {
  if (range.min_age_months == null || range.max_age_months == null) return "no_range"
  if (ageMonths == null) return "unknown_age"
  if (ageMonths < range.min_age_months) return "too_young"
  if (ageMonths > range.max_age_months) return "too_old"
  return "in_range"
}

export function isOutOfRange(fit: AgeFit): boolean {
  return fit === "too_young" || fit === "too_old"
}

/** Whole-year inputs ("3" to "5") → inclusive month bounds (36–71). */
export function yearsToMonthRange(minYears: number, maxYears: number): { min_age_months: number; max_age_months: number } {
  return { min_age_months: minYears * 12, max_age_months: (maxYears + 1) * 12 - 1 }
}

/**
 * Human label: "3–5 yr" when the bounds are whole-year aligned (as created from year inputs),
 * otherwise months ("18–30 mo"). "—" when no range is set.
 */
export function formatAgeRange(range: AgeRange, fallback = "—"): string {
  const { min_age_months: min, max_age_months: max } = range
  if (min == null || max == null) return fallback
  if (min % 12 === 0 && (max + 1) % 12 === 0) return `${min / 12}–${(max + 1) / 12 - 1} yr`
  return `${min}–${max} mo`
}
