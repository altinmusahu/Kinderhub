import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { isAhvNumber, maskAhv, isMaskedValue, externalReferenceSchema } from "@/lib/identifiers"
import { createKidBodySchema, kidDateOfBirthSchema, kidDateOfBirthWarnings } from "@/app/api/modules/kids/kids.validation"
import { parentIdentifiersSchema, createParentsSchema } from "@/app/api/modules/parents/parents.validation"
import { createClassSchema, updateClassSchema } from "@/app/api/modules/classes/classes.validation"
import { createSalaryTrackingSchema } from "@/app/api/modules/salary_tracking/salary_tracking.validation"
import { updateUserSchema } from "@/app/api/modules/user/user.validation"
import { payPeriodPer, payPeriodShort } from "@/lib/pay-period"

const FAMILY = "33333333-3333-4333-8333-333333333333"

describe("AHV-13 detection", () => {
  it.each([
    "756.1234.5678.97",
    "7561234567897",
    "756 1234 5678 97",
    " 756.1234.5678.97 ",
    "756-1234-5678-97",
  ])("detects %j", (v) => expect(isAhvNumber(v)).toBe(true))

  it.each([
    "", "756.1234.5678.9", "757.1234.5678.97", "75612345678970", "FAM-2024-001", "ABC756123456789", null, undefined,
  ])("ignores %j", (v) => expect(isAhvNumber(v as string)).toBe(false))

  it("masks as 756.••••.••••.12 and never leaks other values", () => {
    expect(maskAhv("756.1234.5678.12")).toBe("756.••••.••••.12")
    expect(maskAhv("7561234567812")).toBe("756.••••.••••.12")
    expect(maskAhv("X12345")).toBe("••••45")
    expect(maskAhv("")).toBe("")
    expect(maskAhv(null)).toBeNull()
    expect(isMaskedValue(maskAhv("7561234567812"))).toBe(true)
    expect(isMaskedValue("7561234567812")).toBe(false)
  })
})

describe("external reference (children and parents)", () => {
  it("rejects AHV numbers with or without dots", () => {
    for (const v of ["756.1234.5678.97", "7561234567897"]) {
      const r = externalReferenceSchema.safeParse(v)
      expect(r.success).toBe(false)
      expect(r.error?.issues[0]?.message).toMatch(/AHV\/AVS/)
    }
  })
  it("is optional free text up to 50 chars; empty becomes null", () => {
    expect(externalReferenceSchema.parse("FAM-2024-001")).toBe("FAM-2024-001")
    expect(externalReferenceSchema.parse("")).toBeNull()
    expect(externalReferenceSchema.parse(undefined)).toBeNull()
    expect(externalReferenceSchema.parse(null)).toBeNull()
    expect(externalReferenceSchema.safeParse("x".repeat(51)).success).toBe(false)
  })
  it("applies to parents, where it is no longer required", () => {
    expect(parentIdentifiersSchema.safeParse({ personal_number: "756.1234.5678.97" }).success).toBe(false)
    expect(parentIdentifiersSchema.parse({})).toEqual({})
    expect(createParentsSchema.shape.personal_number.safeParse(undefined).success).toBe(true)
  })
})

describe("child date of birth", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 19, 10)) })
  afterEach(() => vi.useRealTimers())

  it("must be in the past", () => {
    expect(kidDateOfBirthSchema.safeParse("2026-12-20").success).toBe(false)
    expect(kidDateOfBirthSchema.safeParse("2026-12-19").success).toBe(false)
    expect(kidDateOfBirthSchema.safeParse("2026-12-18").success).toBe(true)
  })
  it("must make the child under 18", () => {
    expect(kidDateOfBirthSchema.safeParse("2008-12-19").success).toBe(false) // 18 today
    expect(kidDateOfBirthSchema.safeParse("2008-12-20").success).toBe(true)  // 18 tomorrow
  })
  it("must be a real date", () => {
    expect(kidDateOfBirthSchema.safeParse("2024-02-30").success).toBe(false)
    expect(kidDateOfBirthSchema.safeParse("19/12/2024").success).toBe(false)
  })
  it("warns, without blocking, under 3 months or over 7 years", () => {
    const today = new Date(2026, 11, 19)
    expect(kidDateOfBirthWarnings("2026-10-01", today)).toEqual([expect.stringMatching(/under 3 months/)])
    expect(kidDateOfBirthWarnings("2026-09-19", today)).toEqual([])
    expect(kidDateOfBirthWarnings("2019-12-19", today)).toEqual([])  // turns 7 today
    expect(kidDateOfBirthWarnings("2019-12-18", today)).toEqual([expect.stringMatching(/over 7 years/)])
    expect(kidDateOfBirthSchema.safeParse("2026-10-01").success).toBe(true)
    expect(kidDateOfBirthSchema.safeParse("2015-01-01").success).toBe(true)
  })
  it("POST body drops class_id (enrollment is checked separately) and rejects AHV", () => {
    const parsed = createKidBodySchema.parse({ family_id: FAMILY, firstname: "Mia", lastname: "Keller", date_of_birth: "2022-06-10", class_id: "c1", allergy: "Peanuts", special: "Asthma" })
    expect(parsed).not.toHaveProperty("class_id")
    // Health data is never taken here (it goes to the Health tab, behind kid_health).
    expect(parsed).not.toHaveProperty("allergy")
    expect(parsed).not.toHaveProperty("special")
    expect(parsed).toMatchObject({ gender: "Other", personal_number: null })
    expect(createKidBodySchema.safeParse({ family_id: FAMILY, firstname: "Mia", lastname: "Keller", date_of_birth: "2022-06-10", personal_number: "7561234567897" }).success).toBe(false)
  })
})

describe("class age range schema", () => {
  const base = {
    name: "Willow", location_id: FAMILY, starts_at: "2026-08-01", ends_at: "2027-07-31",
    capacity: 12, lead_user_id: FAMILY,
  }
  it("requires integer month bounds with min ≤ max, under 18 years", () => {
    expect(createClassSchema.safeParse({ ...base, min_age_months: 36, max_age_months: 71 }).success).toBe(true)
    expect(createClassSchema.safeParse({ ...base, min_age_months: 72, max_age_months: 36 }).success).toBe(false)
    expect(createClassSchema.safeParse({ ...base, min_age_months: 36.5, max_age_months: 71 }).success).toBe(false)
    expect(createClassSchema.safeParse({ ...base, min_age_months: 0, max_age_months: 217 }).success).toBe(false)
    expect(createClassSchema.safeParse({ ...base }).success).toBe(false)
  })
  it("updates both bounds together or neither", () => {
    expect(updateClassSchema.safeParse({ name: "Oak" }).success).toBe(true)
    expect(updateClassSchema.safeParse({ min_age_months: 24 }).success).toBe(false)
    expect(updateClassSchema.safeParse({ min_age_months: 24, max_age_months: 47 }).success).toBe(true)
  })
})

describe("salary pay period", () => {
  it("defaults to monthly and only accepts monthly/hourly/yearly", () => {
    const base = { date: "2026-01-01", salary: "1200", currency_id: "chf" }
    expect(createSalaryTrackingSchema.parse(base).pay_period).toBe("monthly")
    expect(createSalaryTrackingSchema.parse({ ...base, pay_period: "hourly" }).pay_period).toBe("hourly")
    expect(createSalaryTrackingSchema.safeParse({ ...base, pay_period: "weekly" }).success).toBe(false)
  })
  it("labels periods, falling back to monthly for old/unknown values", () => {
    expect(payPeriodPer("monthly")).toBe("per month")
    expect(payPeriodPer("yearly")).toBe("per year")
    expect(payPeriodShort("hourly")).toBe("/ hr")
    expect(payPeriodPer(null)).toBe("per month")
  })
})

describe("staff AHV on update", () => {
  it("allows clearing it", () => {
    expect(updateUserSchema.parse({ personal_number: "" }).personal_number).toBe("")
  })
})
