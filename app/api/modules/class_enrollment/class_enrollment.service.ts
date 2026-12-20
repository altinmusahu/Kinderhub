import { toIsoDate } from "@/lib/age-range"
import { fullDaysFor } from "@/lib/bookings"
import { ClassEnrollmentRepository } from "./class_enrollment.repository"
import type { EnrollmentClass, EnrollmentDecision, EnrollmentKid } from "./class_enrollment.types"
import type { EnrollKidInput } from "./class_enrollment.validation"
import { KidBookingsService } from "../kid_bookings/kid_bookings.service"
import { KidBookingsRepository } from "../kid_bookings/kid_bookings.repository"
import { EnrollmentBlockedError, EnrollmentNotFoundError, evaluateEnrollment } from "./class_enrollment.rules"

export { EnrollmentBlockedError, EnrollmentNotFoundError, evaluateEnrollment }

export const ClassEnrollmentService = {
  /**
   * Enrolls a kid in a class from today: an active booking with every open weekday of the
   * class 'full' (the Kita corrects the days on the child's Bookings card). Capacity is checked
   * per weekday against the class's active bookings, and the age range as before. Throws
   * EnrollmentBlockedError (→ 409) when blocked, EnrollmentNotFoundError (→ 404) for a class or
   * kid outside the tenant.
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
      KidBookingsRepository.findClass(args.tenantId, args.classId),
      ClassEnrollmentRepository.findKid(args.kidId, args.tenantId),
    ])
    if (!cls) throw new EnrollmentNotFoundError("Class not found")
    if (!kid) throw new EnrollmentNotFoundError("Child not found")
    const enrollmentClass: EnrollmentClass = {
      id: cls.id, name: cls.name, capacity: cls.capacity, min_age_months: cls.min_age_months,
      max_age_months: cls.max_age_months, starts_at: cls.starts_at,
    }

    // Already in this class: a no-op, like before (even when the class is full).
    const pre = evaluateEnrollment({ kid, cls: enrollmentClass, capacity: { ok: true }, input: args.input, canOverrideAge: args.canOverrideAge, today: args.today })
    if (pre.ok && pre.already_enrolled) return { cls: enrollmentClass, kid, decision: pre }

    const saved = await KidBookingsService.save({
      tenantId: args.tenantId,
      userId: args.userId,
      kidId: kid.id,
      input: {
        class_id: cls.id,
        valid_from: toIsoDate(args.today ?? new Date()),
        valid_until: null,
        days: fullDaysFor(cls.schedule),
        status: "active",
        override_age_range: args.input.override_age_range,
        override_reason: args.input.override_reason,
      },
      canOverrideAge: args.canOverrideAge,
      today: args.today,
    })
    const decision = evaluateEnrollment({ kid, cls: enrollmentClass, capacity: { ok: true }, input: args.input, canOverrideAge: args.canOverrideAge, today: args.today, ignoreCurrentClass: true })
    if (!decision.ok) throw new Error("Unexpected enrollment decision")
    return { cls: enrollmentClass, kid, decision: { ...decision, override: saved.overridden ? decision.override : null } }
  },

  async getOverriddenKidIds(classId: string, tenantId: string): Promise<string[]> {
    return ClassEnrollmentRepository.findOverriddenKidIds(classId, tenantId)
  },
}
