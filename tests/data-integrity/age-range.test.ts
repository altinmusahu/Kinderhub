import { describe, it, expect } from "vitest"
import {
  ageFit, ageInMonthsAt, enrollmentReferenceDate, formatAgeRange, toIsoDate, yearsToMonthRange,
} from "@/lib/age-range"

describe("ageInMonthsAt", () => {
  it("counts completed calendar months", () => {
    expect(ageInMonthsAt("2023-03-15", "2026-03-15")).toBe(36)
    expect(ageInMonthsAt("2023-03-15", "2026-03-14")).toBe(35)
    expect(ageInMonthsAt("2023-03-31", "2023-04-30")).toBe(0)
    expect(ageInMonthsAt("2023-01-31", "2023-03-01")).toBe(1)
  })

  it("returns null for invalid dates and is negative for future births", () => {
    expect(ageInMonthsAt("not a date", "2026-01-01")).toBeNull()
    expect(ageInMonthsAt("2027-01-01", "2026-01-01")).toBe(-12)
  })
})

describe("class age range", () => {
  const threeToFive = yearsToMonthRange(3, 5)

  it("maps whole years to inclusive month bounds (3–5 → 36–71, 2–3 → 24–47)", () => {
    expect(threeToFive).toEqual({ min_age_months: 36, max_age_months: 71 })
    expect(yearsToMonthRange(2, 3)).toEqual({ min_age_months: 24, max_age_months: 47 })
  })

  it("rejects the reported case: 23 months in a 3–5 class", () => {
    expect(ageFit(23, threeToFive)).toBe("too_young")
  })

  it("admits the whole span from the 3rd birthday until the day before the 6th", () => {
    expect(ageFit(35, threeToFive)).toBe("too_young")
    expect(ageFit(36, threeToFive)).toBe("in_range")
    expect(ageFit(71, threeToFive)).toBe("in_range")
    expect(ageFit(72, threeToFive)).toBe("too_old")
  })

  it("doesn't enforce when the class has no range, and flags a missing DOB", () => {
    expect(ageFit(5, { min_age_months: null, max_age_months: null })).toBe("no_range")
    expect(ageFit(null, threeToFive)).toBe("unknown_age")
  })

  it("formats year-aligned ranges in years and others in months", () => {
    expect(formatAgeRange(threeToFive)).toBe("3–5 yr")
    expect(formatAgeRange({ min_age_months: 18, max_age_months: 30 })).toBe("18–30 mo")
    expect(formatAgeRange({ min_age_months: null, max_age_months: null })).toBe("—")
  })
})

describe("enrollmentReferenceDate", () => {
  const today = new Date(2026, 11, 19) // 19/12/2026

  it("uses the class start date while it is in the future, otherwise today", () => {
    expect(enrollmentReferenceDate("2027-08-01", today)).toBe("2027-08-01")
    expect(enrollmentReferenceDate("2026-08-01", today)).toBe("2026-12-19")
    expect(enrollmentReferenceDate(null, today)).toBe("2026-12-19")
    expect(toIsoDate(today)).toBe("2026-12-19")
  })
})
