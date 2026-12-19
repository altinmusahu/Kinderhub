import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }))

const repo = vi.hoisted(() => ({
  findClass: vi.fn(),
  findKid: vi.fn(),
  countEnrolled: vi.fn(),
  enrollAtomically: vi.fn(),
  findOverriddenKidIds: vi.fn(),
}))
vi.mock("@/app/api/modules/class_enrollment/class_enrollment.repository", () => ({ ClassEnrollmentRepository: repo }))

import {
  ClassEnrollmentService, EnrollmentBlockedError, EnrollmentNotFoundError, evaluateEnrollment,
} from "@/app/api/modules/class_enrollment/class_enrollment.service"
import { enrollKidSchema } from "@/app/api/modules/class_enrollment/class_enrollment.validation"
import type { EnrollmentClass, EnrollmentKid } from "@/app/api/modules/class_enrollment/class_enrollment.types"

const TENANT = "11111111-1111-4111-8111-111111111111"
const USER = "22222222-2222-4222-8222-222222222222"
const TODAY = new Date(2026, 11, 19)

const cls = (over: Partial<EnrollmentClass> = {}): EnrollmentClass => ({
  id: "c1", name: "Willow", capacity: 12, min_age_months: 36, max_age_months: 71, starts_at: "2026-08-01", ...over,
})
const kid = (over: Partial<EnrollmentKid> = {}): EnrollmentKid => ({
  id: "k1", firstname: "Mia", lastname: "Keller", date_of_birth: "2022-06-10", class_id: null, family_id: "f1", ...over,
})
const plain = enrollKidSchema.parse({})
const withOverride = enrollKidSchema.parse({ override_age_range: true, override_reason: "Sibling already in class" })

beforeEach(() => vi.clearAllMocks())

describe("evaluateEnrollment", () => {
  it("enrolls a child inside the range when there is a spot", () => {
    const d = evaluateEnrollment({ kid: kid(), cls: cls(), enrolledCount: 3, input: plain, canOverrideAge: false, today: TODAY })
    expect(d).toMatchObject({ ok: true, override: null, details: { kid_age_months: 54, age_fit: "in_range" } })
  })

  it("blocks a 23-month-old in a 3–5 class", () => {
    const d = evaluateEnrollment({ kid: kid({ date_of_birth: "2025-01-05" }), cls: cls(), enrolledCount: 0, input: plain, canOverrideAge: true, today: TODAY })
    expect(d).toMatchObject({ ok: false, code: "AGE_OUT_OF_RANGE", details: { kid_age_months: 23, age_fit: "too_young" } })
  })

  it("blocks a child who is too old", () => {
    const d = evaluateEnrollment({ kid: kid({ date_of_birth: "2020-01-01" }), cls: cls(), enrolledCount: 0, input: plain, canOverrideAge: true, today: TODAY })
    expect(d).toMatchObject({ ok: false, code: "AGE_OUT_OF_RANGE", details: { age_fit: "too_old" } })
  })

  it("allows an out-of-range child only with an override, a reason and permission", () => {
    const young = kid({ date_of_birth: "2025-01-05" })
    expect(evaluateEnrollment({ kid: young, cls: cls(), enrolledCount: 0, input: withOverride, canOverrideAge: false, today: TODAY }))
      .toMatchObject({ ok: false, code: "OVERRIDE_NOT_ALLOWED" })
    expect(evaluateEnrollment({ kid: young, cls: cls(), enrolledCount: 0, input: withOverride, canOverrideAge: true, today: TODAY }))
      .toMatchObject({ ok: true, override: { reason: "Sibling already in class" } })
  })

  it("blocks over capacity even with an override, and checks capacity first", () => {
    const d = evaluateEnrollment({ kid: kid({ date_of_birth: "2025-01-05" }), cls: cls({ capacity: 2 }), enrolledCount: 2, input: withOverride, canOverrideAge: true, today: TODAY })
    expect(d).toMatchObject({ ok: false, code: "CLASS_FULL", details: { capacity: 2, enrolled: 2 } })
    expect(d.ok ? "" : d.message).toMatch(/waitlist/i)
  })

  it("checks age at the class start date when the class hasn't started yet", () => {
    // 34 months today, 36 months on 01/02/2027 when the class starts.
    const k = kid({ date_of_birth: "2024-02-01" })
    expect(evaluateEnrollment({ kid: k, cls: cls({ starts_at: "2027-02-01" }), enrolledCount: 0, input: plain, canOverrideAge: false, today: TODAY }))
      .toMatchObject({ ok: true, details: { reference_date: "2027-02-01", kid_age_months: 36 } })
    expect(evaluateEnrollment({ kid: k, cls: cls({ starts_at: "2026-08-01" }), enrolledCount: 0, input: plain, canOverrideAge: false, today: TODAY }))
      .toMatchObject({ ok: false, code: "AGE_OUT_OF_RANGE" })
  })

  it("doesn't enforce an age range the class doesn't have", () => {
    const d = evaluateEnrollment({ kid: kid({ date_of_birth: "2025-01-05" }), cls: cls({ min_age_months: null, max_age_months: null }), enrolledCount: 0, input: plain, canOverrideAge: false, today: TODAY })
    expect(d).toMatchObject({ ok: true, details: { age_fit: "no_range" } })
  })

  it("treats re-enrolling the same class as a no-op, even when full", () => {
    const d = evaluateEnrollment({ kid: kid({ class_id: "c1" }), cls: cls({ capacity: 1 }), enrolledCount: 1, input: plain, canOverrideAge: false, today: TODAY })
    expect(d).toMatchObject({ ok: true, already_enrolled: true })
  })
})

describe("enrollKidSchema", () => {
  it("accepts an empty body", () => {
    expect(enrollKidSchema.parse({})).toEqual({ override_age_range: false })
  })
  it("requires a reason of at least 5 characters to override", () => {
    expect(enrollKidSchema.safeParse({ override_age_range: true }).success).toBe(false)
    expect(enrollKidSchema.safeParse({ override_age_range: true, override_reason: " ok " }).success).toBe(false)
    expect(enrollKidSchema.safeParse({ override_age_range: true, override_reason: "x".repeat(501) }).success).toBe(false)
  })
})

describe("ClassEnrollmentService.enroll", () => {
  const args = { tenantId: TENANT, userId: USER, classId: "c1", kidId: "k1", canOverrideAge: true, today: TODAY }

  it("enrolls through the locked database function and passes the override for its audit row", async () => {
    repo.findClass.mockResolvedValue(cls())
    repo.findKid.mockResolvedValue(kid({ date_of_birth: "2025-01-05" }))
    repo.countEnrolled.mockResolvedValue(0)
    repo.enrollAtomically.mockResolvedValue("ENROLLED")

    const res = await ClassEnrollmentService.enroll({ ...args, input: withOverride })

    expect(repo.enrollAtomically).toHaveBeenCalledWith({
      tenantId: TENANT, classId: "c1", kidId: "k1", createdBy: USER,
      overrideReason: "Sibling already in class", kidAgeMonths: 23, referenceDate: "2026-12-19",
    })
    expect(res.decision.override).toMatchObject({ reason: "Sibling already in class" })
  })

  it("passes no override reason for an in-range child", async () => {
    repo.findClass.mockResolvedValue(cls())
    repo.findKid.mockResolvedValue(kid())
    repo.countEnrolled.mockResolvedValue(0)
    repo.enrollAtomically.mockResolvedValue("ENROLLED")
    await ClassEnrollmentService.enroll({ ...args, input: plain })
    expect(repo.enrollAtomically).toHaveBeenCalledWith(expect.objectContaining({ overrideReason: null }))
  })

  it("writes nothing when blocked by the pre-check", async () => {
    repo.findClass.mockResolvedValue(cls({ capacity: 1 }))
    repo.findKid.mockResolvedValue(kid())
    repo.countEnrolled.mockResolvedValue(1)
    await expect(ClassEnrollmentService.enroll({ ...args, input: plain })).rejects.toMatchObject({ code: "CLASS_FULL" })
    await expect(ClassEnrollmentService.enroll({ ...args, input: plain })).rejects.toBeInstanceOf(EnrollmentBlockedError)
    expect(repo.enrollAtomically).not.toHaveBeenCalled()
  })

  it("reports CLASS_FULL when the last spot was taken concurrently (locked re-check in the database)", async () => {
    repo.findClass.mockResolvedValue(cls({ capacity: 1 }))
    repo.findKid.mockResolvedValue(kid())
    repo.countEnrolled.mockResolvedValue(0) // looked free at pre-check time
    repo.enrollAtomically.mockResolvedValue("CLASS_FULL")
    await expect(ClassEnrollmentService.enroll({ ...args, input: plain }))
      .rejects.toMatchObject({ code: "CLASS_FULL", message: expect.stringContaining("just filled up") })
  })

  it("maps ALREADY_ENROLLED to a no-op success without an override", async () => {
    repo.findClass.mockResolvedValue(cls())
    repo.findKid.mockResolvedValue(kid({ date_of_birth: "2025-01-05" }))
    repo.countEnrolled.mockResolvedValue(0)
    repo.enrollAtomically.mockResolvedValue("ALREADY_ENROLLED")
    const res = await ClassEnrollmentService.enroll({ ...args, input: withOverride })
    expect(res.decision).toMatchObject({ already_enrolled: true, override: null })
  })

  it.each([["CLASS_NOT_FOUND"], ["KID_NOT_FOUND"]])("maps %s from the database to a 404 error", async (code) => {
    repo.findClass.mockResolvedValue(cls())
    repo.findKid.mockResolvedValue(kid())
    repo.countEnrolled.mockResolvedValue(0)
    repo.enrollAtomically.mockResolvedValue(code)
    await expect(ClassEnrollmentService.enroll({ ...args, input: plain })).rejects.toBeInstanceOf(EnrollmentNotFoundError)
  })

  it("looks the class and child up in the caller's tenant only, and 404s otherwise", async () => {
    repo.findClass.mockResolvedValue(cls())
    repo.findKid.mockResolvedValue(null)
    await expect(ClassEnrollmentService.enroll({ ...args, input: plain })).rejects.toBeInstanceOf(EnrollmentNotFoundError)
    expect(repo.findClass).toHaveBeenCalledWith("c1", TENANT)
    expect(repo.findKid).toHaveBeenCalledWith("k1", TENANT)
    expect(repo.enrollAtomically).not.toHaveBeenCalled()
  })

  it("counts enrolled children within the tenant", async () => {
    repo.findClass.mockResolvedValue(cls())
    repo.findKid.mockResolvedValue(kid())
    repo.countEnrolled.mockResolvedValue(0)
    repo.enrollAtomically.mockResolvedValue("ENROLLED")
    await ClassEnrollmentService.enroll({ ...args, input: plain })
    expect(repo.countEnrolled).toHaveBeenCalledWith("c1", TENANT)
  })
})
