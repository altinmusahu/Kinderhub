import { toIsoDate } from "@/lib/age-range"
import { carePercentage, checkWeekdayCapacity, coversDate, scheduleWeekdays, bookedDays, type CapacityCheck } from "@/lib/bookings"
import { TenantSettingsService } from "../tenant_settings/tenant_settings.service"
import { ClassEnrollmentRepository } from "../class_enrollment/class_enrollment.repository"
import { EnrollmentBlockedError, EnrollmentNotFoundError, evaluateEnrollment } from "../class_enrollment/class_enrollment.rules"
import type { EnrollmentClass, EnrollmentKid } from "../class_enrollment/class_enrollment.types"
import { KidBookingsRepository } from "./kid_bookings.repository"
import type { BookingClass, KidBooking, KidBookingView } from "./kid_bookings.types"
import { saveBookingSchema, type SaveBookingInput } from "./kid_bookings.validation"
import { WaitlistRepository } from "../waitlist/waitlist.repository"
import { PIPELINE_FORECAST_STAGES } from "../waitlist/waitlist.types"
import {
  buildForecast, forecastMonths, toForecastClass,
  type ForecastBooking, type ForecastMonth, type ForecastPipelineEntry, type ForecastRow,
} from "@/lib/forecast"

export class BookingInvalidError extends Error {}
export class BookingConflictError extends Error {}

export type SavedBooking = {
  booking: KidBooking
  cls: BookingClass
  kid: EnrollmentKid
  /** Set when the age range was overridden (the reason stays in class_enrollment_overrides). */
  overridden: boolean
}

function asEnrollmentClass(c: BookingClass): EnrollmentClass {
  return { id: c.id, name: c.name, capacity: c.capacity, min_age_months: c.min_age_months, max_age_months: c.max_age_months, starts_at: c.starts_at }
}

export const KidBookingsService = {
  async listForKid(tenantId: string, kidId: string): Promise<KidBookingView[]> {
    return KidBookingsRepository.listForKid(tenantId, kidId)
  },

  async dayUnits(tenantId: string) {
    return TenantSettingsService.get(tenantId, "booking.day_units")
  },

  /**
   * Creates (bookingId null) or corrects a booking. For an active booking the class's capacity
   * is checked per weekday (here for the message, then again under a lock in
   * save_kid_booking()); a new class is checked against its age range, which needs an override
   * with a reason to bypass, as before. kids.class_id follows the booking active today.
   * Throws EnrollmentBlockedError (409), EnrollmentNotFoundError (404), BookingInvalidError (400),
   * BookingConflictError (409).
   */
  async save(args: {
    tenantId: string
    userId: string | null
    kidId: string
    bookingId?: string | null
    input: unknown
    canOverrideAge: boolean
    today?: Date
  }): Promise<SavedBooking> {
    const input: SaveBookingInput = saveBookingSchema.parse(args.input)
    const todayIso = toIsoDate(args.today ?? new Date())
    const [cls, kid, existing] = await Promise.all([
      KidBookingsRepository.findClass(args.tenantId, input.class_id),
      ClassEnrollmentRepository.findKid(args.kidId, args.tenantId),
      args.bookingId ? KidBookingsRepository.findById(args.tenantId, args.bookingId) : Promise.resolve(null),
    ])
    if (!cls) throw new EnrollmentNotFoundError("Class not found")
    if (!kid) throw new EnrollmentNotFoundError("Child not found")
    if (args.bookingId && (!existing || existing.kid_id !== kid.id)) throw new EnrollmentNotFoundError("Booking not found")

    const open = new Set(scheduleWeekdays(cls.schedule))
    const closed = bookedDays(input.days).filter((d) => !open.has(d))
    if (input.status !== "ended" && closed.length) {
      throw new BookingInvalidError(`${cls.name} is closed on ${closed.join(", ")}.`)
    }

    let overrideReason: string | null = null
    let ageMonths: number | null = null
    let referenceDate: string | null = null
    if (input.status !== "ended") {
      const capacity: CapacityCheck = input.status === "active"
        ? checkWeekdayCapacity({
            capacity: cls.capacity,
            existing: await KidBookingsRepository.activeForClass(args.tenantId, cls.id),
            booking: { kid_id: kid.id, valid_from: input.valid_from, valid_until: input.valid_until, days: input.days },
          })
        : { ok: true }
      const decision = evaluateEnrollment({
        kid, cls: asEnrollmentClass(cls), capacity, canOverrideAge: args.canOverrideAge, today: args.today,
        input: { override_age_range: input.override_age_range, override_reason: input.override_reason },
        ignoreCurrentClass: true,
      })
      // The age range is checked when a child joins a class, not on every correction of a booking.
      const joiningClass = !existing || existing.class_id !== cls.id
      if (!decision.ok && (decision.code === "CLASS_FULL" || joiningClass)) {
        throw new EnrollmentBlockedError(decision.code, decision.message, decision.details)
      }
      if (decision.ok && decision.override && joiningClass) {
        overrideReason = decision.override.reason
        ageMonths = decision.details.kid_age_months
        referenceDate = decision.details.reference_date
      }
    }

    const units = await TenantSettingsService.get(args.tenantId, "booking.day_units")
    const result = await KidBookingsRepository.save({
      tenantId: args.tenantId,
      bookingId: args.bookingId ?? null,
      kidId: kid.id,
      classId: cls.id,
      days: input.days,
      validFrom: input.valid_from,
      validUntil: input.valid_until,
      status: input.status,
      carePercentage: carePercentage(input.days, units),
      createdBy: args.userId,
      overrideReason,
      kidAgeMonths: ageMonths,
      referenceDate,
      today: todayIso,
    })

    switch (result.code) {
      case "SAVED": {
        const booking = await KidBookingsRepository.findById(args.tenantId, result.booking_id)
        if (!booking) throw new Error("Saved booking not found")
        return { booking, cls, kid, overridden: overrideReason !== null }
      }
      case "CLASS_FULL":
        // Someone else took the place between the check above and the locked re-check.
        throw new EnrollmentBlockedError("CLASS_FULL", `${cls.name} just filled up on ${result.weekday}. Book other days or use the waitlist.`, {
          class_id: cls.id, kid_id: kid.id, capacity: cls.capacity, enrolled: cls.capacity, kid_age_months: null,
          min_age_months: cls.min_age_months, max_age_months: cls.max_age_months, reference_date: result.date,
          age_fit: "unknown_age", full_weekdays: [result.weekday],
        })
      case "OVERLAP":
        throw new BookingConflictError("This child already has an active booking that starts on or after this date. Edit or end that one first.")
      case "CLASS_NOT_FOUND":
        throw new EnrollmentNotFoundError("Class not found")
      case "KID_NOT_FOUND":
        throw new EnrollmentNotFoundError("Child not found")
      case "BOOKING_NOT_FOUND":
        throw new EnrollmentNotFoundError("Booking not found")
      default:
        throw new Error(`Unexpected booking result: ${JSON.stringify(result)}`)
    }
  },

  /** Withdraws a planned booking (an offer that won't become a contract). */
  async removePlanned(tenantId: string, kidId: string, bookingId: string): Promise<void> {
    const b = await KidBookingsRepository.findById(tenantId, bookingId)
    if (!b || b.kid_id !== kidId) throw new EnrollmentNotFoundError("Booking not found")
    if (b.status !== "planned") throw new BookingConflictError("Only a planned booking can be deleted. End an active booking instead.")
    if (!(await KidBookingsRepository.deletePlanned(tenantId, bookingId))) throw new BookingConflictError("This booking changed meanwhile. Reload and try again.")
  },

  /**
   * Daily (cron): ends active bookings whose end date has passed and moves kids.class_id to the
   * booking active today. A child with no active booking left becomes 'left'.
   */
  async syncDaily(today: Date = new Date()): Promise<{ tenants: number; kids: number }> {
    const todayIso = toIsoDate(today)
    let kids = 0
    const tenants = await KidBookingsRepository.tenantIds()
    for (const tenantId of tenants) {
      const ended = await KidBookingsRepository.endExpired(tenantId, todayIso)
      const starting = await KidBookingsRepository.startingToday(tenantId, todayIso)
      const ids = [...new Set([...ended, ...starting])]
      const active = await KidBookingsRepository.activeForKids(tenantId, ids)
      for (const kidId of ids) {
        const mine = active.filter((b) => b.kid_id === kidId)
        const current = mine.filter((b) => coversDate(b, todayIso)).sort((a, b) => b.valid_from.localeCompare(a.valid_from))[0]
        const left = mine.length === 0 && ended.includes(kidId)
        await KidBookingsRepository.setKidClass(tenantId, kidId, current?.class_id ?? null, current ? "enrolled" : left ? "left" : undefined)
        kids++
      }
    }
    return { tenants: tenants.length, kids }
  },

  /**
   * Classes × weekdays × the next 12 months from active bookings, plus the pipeline layer
   * (enquiries in offered / contract_sent). Returns the rows behind every number too, so the
   * page can list them on click without another request.
   */
  async forecast(tenantId: string, today: Date = new Date(), months = 12): Promise<{
    months: ForecastMonth[]; rows: ForecastRow[]; bookings: ForecastBooking[]; pipeline: ForecastPipelineEntry[]
  }> {
    const todayIso = toIsoDate(today)
    const [classes, active, entries] = await Promise.all([
      KidBookingsRepository.listClasses(tenantId),
      KidBookingsRepository.activeFrom(tenantId, todayIso),
      WaitlistRepository.list(tenantId, { stages: PIPELINE_FORECAST_STAGES }),
    ])
    const m = forecastMonths(todayIso, months)
    const bookings: ForecastBooking[] = active.map((b) => ({
      booking_id: b.id, class_id: b.class_id, kid_id: b.kid_id, kid_name: b.kid_name,
      valid_from: b.valid_from, valid_until: b.valid_until, days: b.days,
    }))
    const pipeline: ForecastPipelineEntry[] = entries.map((e) => ({
      id: e.id, kid_id: e.kid_id, kid_name: `${e.firstname ?? ""} ${e.lastname ?? ""}`.trim(), class_id: e.class_id,
      stage: e.stage, desired_start_date: e.desired_start_date, desired_days: e.desired_days,
    }))
    return { months: m, rows: buildForecast(classes.map(toForecastClass), bookings, pipeline, m), bookings, pipeline }
  },
}
