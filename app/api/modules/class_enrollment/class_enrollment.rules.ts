import { ageFit, ageInMonthsAt, enrollmentReferenceDate, formatAgeRange, isOutOfRange } from "@/lib/age-range"
import { describeConflicts, type CapacityCheck } from "@/lib/bookings"
import type {
  EnrollmentBlockCode, EnrollmentBlockDetails, EnrollmentClass, EnrollmentDecision, EnrollmentKid,
} from "./class_enrollment.types"
import type { EnrollKidInput } from "./class_enrollment.validation"

// Pure enrollment rules, shared by ClassEnrollmentService and KidBookingsService (no I/O).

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
 *
 * Capacity: `capacity` is the per-weekday check of the booking (lib/bookings.ts
 * checkWeekdayCapacity), which is what the services pass. Without it, `enrolledCount` is
 * compared with the class capacity (a head count).
 */
export function evaluateEnrollment(args: {
  kid: EnrollmentKid
  cls: EnrollmentClass
  enrolledCount?: number
  capacity?: CapacityCheck
  input: EnrollKidInput
  canOverrideAge: boolean
  today?: Date
  /** Skip the "already in this class" shortcut (editing an existing booking). */
  ignoreCurrentClass?: boolean
}): EnrollmentDecision {
  const { kid, cls, input, canOverrideAge } = args
  const firstConflict = args.capacity && !args.capacity.ok ? args.capacity.conflicts[0] : null
  const enrolledCount = firstConflict ? firstConflict.booked : args.enrolledCount ?? 0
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

  if (!args.ignoreCurrentClass && kid.class_id === cls.id) {
    return { ok: true, already_enrolled: true, override: null, details }
  }

  if (args.capacity && !args.capacity.ok) {
    return {
      ok: false,
      code: "CLASS_FULL",
      message: `${cls.name} is full on ${describeConflicts(args.capacity.conflicts)}. Book other days or add ${kidName} to the waitlist instead.`,
      details: { ...details, full_weekdays: [...new Set(args.capacity.conflicts.map((c) => c.weekday))] },
    }
  }
  if (!args.capacity && enrolledCount >= cls.capacity) {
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

