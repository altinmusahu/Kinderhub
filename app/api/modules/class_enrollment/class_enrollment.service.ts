import { ageFit, ageInMonthsAt, enrollmentReferenceDate, formatAgeRange, isOutOfRange } from "@/lib/age-range"
import { ClassEnrollmentRepository } from "./class_enrollment.repository"
import type {
  EnrollmentBlockCode, EnrollmentBlockDetails, EnrollmentClass, EnrollmentDecision, EnrollmentKid,
} from "./class_enrollment.types"
import type { EnrollKidInput } from "./class_enrollment.validation"

export class EnrollmentBlockedError extends Error {
  constructor(public code: EnrollmentBlockCode, message: string, public details: EnrollmentBlockDetails) {
    super(message)
    this.name = "EnrollmentBlockedError"
  }
}

export class EnrollmentNotFoundError extends Error {}

/**
 * Pure decision: may `kid` join `cls` right now? Capacity is checked first and can't be
 * overridden (the caller offers the waitlist). An age outside the range needs an explicit
 * override, with a reason, from someone allowed to override.
 */
export function evaluateEnrollment(args: {
  kid: EnrollmentKid
  cls: EnrollmentClass
  enrolledCount: number
  input: EnrollKidInput
  canOverrideAge: boolean
  today?: Date
}): EnrollmentDecision {
  const { kid, cls, enrolledCount, input, canOverrideAge } = args
  const referenceDate = enrollmentReferenceDate(cls.starts_at, args.today)
  const ageMonths = kid.date_of_birth ? ageInMonthsAt(kid.date_of_birth, referenceDate) : null
  const fit = ageFit(ageMonths, cls)
  const details: EnrollmentBlockDetails = {
    class_id: cls.id,
    kid_id: kid.id,
    capacity: cls.capacity,
    enrolled: enrolledCount,
    kid_age_months: ageMonths,
    min_age_months: cls.min_age_months,
    max_age_months: cls.max_age_months,
    reference_date: referenceDate,
    age_fit: fit,
  }
  const kidName = `${kid.firstname} ${kid.lastname}`.trim()

  if (kid.class_id === cls.id) {
    return { ok: true, already_enrolled: true, override: null, details }
  }

  if (enrolledCount >= cls.capacity) {
    return {
      ok: false,
      code: "CLASS_FULL",
      message: `${cls.name} is full (${enrolledCount}/${cls.capacity}). Add ${kidName} to the waitlist instead.`,
      details,
    }
  }

  if (isOutOfRange(fit) || fit === "unknown_age") {
    if (!input.override_age_range) {
      const why = fit === "unknown_age"
        ? `${kidName} has no valid date of birth`
        : `${kidName} is ${fit === "too_young" ? "younger" : "older"} than the class age range (${formatAgeRange(cls)}) on ${referenceDate}`
      return { ok: false, code: "AGE_OUT_OF_RANGE", message: `${why}.`, details }
    }
    if (!canOverrideAge) {
      return {
        ok: false,
        code: "OVERRIDE_NOT_ALLOWED",
        message: "You need edit access to this class to override its age range.",
        details,
      }
    }
    return { ok: true, already_enrolled: false, override: { reason: input.override_reason ?? "" }, details }
  }

  return { ok: true, already_enrolled: false, override: null, details }
}

export const ClassEnrollmentService = {
  /**
   * Enrolls a kid in a class after checking capacity and age range. Throws
   * EnrollmentBlockedError (→ 409) when blocked, EnrollmentNotFoundError (→ 404) for a class
   * or kid outside the tenant.
   *
   * The age range (and override permission) is decided here; capacity is checked here for a
   * helpful message and then again by enroll_kid_in_class(), which locks the class row so
   * two simultaneous requests can't both take the last spot.
   */
  async enroll(args: {
    tenantId: string
    userId: string
    classId: string
    kidId: string
    input: EnrollKidInput
    canOverrideAge: boolean
    today?: Date
  }): Promise<{ cls: EnrollmentClass; kid: EnrollmentKid; decision: Extract<EnrollmentDecision, { ok: true }> }> {
    const [cls, kid] = await Promise.all([
      ClassEnrollmentRepository.findClass(args.classId, args.tenantId),
      ClassEnrollmentRepository.findKid(args.kidId, args.tenantId),
    ])
    if (!cls) throw new EnrollmentNotFoundError("Class not found")
    if (!kid) throw new EnrollmentNotFoundError("Child not found")

    const enrolledCount = await ClassEnrollmentRepository.countEnrolled(cls.id, args.tenantId)
    const decision = evaluateEnrollment({
      kid, cls, enrolledCount, input: args.input, canOverrideAge: args.canOverrideAge, today: args.today,
    })
    if (!decision.ok) throw new EnrollmentBlockedError(decision.code, decision.message, decision.details)
    if (decision.already_enrolled) return { cls, kid, decision }

    const result = await ClassEnrollmentRepository.enrollAtomically({
      tenantId: args.tenantId,
      classId: cls.id,
      kidId: kid.id,
      createdBy: args.userId,
      overrideReason: decision.override?.reason ?? null,
      kidAgeMonths: decision.details.kid_age_months,
      referenceDate: decision.details.reference_date,
    })
    switch (result) {
      case "ENROLLED":
        return { cls, kid, decision }
      case "ALREADY_ENROLLED":
        return { cls, kid, decision: { ...decision, already_enrolled: true, override: null } }
      case "CLASS_FULL": {
        // Someone else took the last spot between the check above and the locked re-check.
        const name = `${kid.firstname} ${kid.lastname}`.trim()
        throw new EnrollmentBlockedError(
          "CLASS_FULL",
          `${cls.name} just filled up. Add ${name} to the waitlist instead.`,
          { ...decision.details, enrolled: cls.capacity },
        )
      }
      case "CLASS_NOT_FOUND":
        throw new EnrollmentNotFoundError("Class not found")
      case "KID_NOT_FOUND":
        throw new EnrollmentNotFoundError("Child not found")
      default:
        throw new Error(`Unexpected enrollment result: ${String(result)}`)
    }
  },

  async getOverriddenKidIds(classId: string, tenantId: string): Promise<string[]> {
    return ClassEnrollmentRepository.findOverriddenKidIds(classId, tenantId)
  },
}
