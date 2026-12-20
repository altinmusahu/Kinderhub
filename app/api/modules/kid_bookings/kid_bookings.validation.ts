import { z } from "zod"
import { BOOKING_DAY_VALUES, WEEKDAYS, bookedDays, normaliseDays } from "@/lib/bookings"
import { BOOKING_STATUSES } from "./kid_bookings.types"

const isoDate = z.string().date("Use a valid date (YYYY-MM-DD)")

/** weekday → 'full' | 'half_am' | 'half_pm' | 'none'; unknown keys are refused, missing ones are 'none'. */
export const bookingDaysSchema = z
  .partialRecord(z.enum(WEEKDAYS, { message: "Unknown weekday" }), z.enum(BOOKING_DAY_VALUES, { message: "Unknown day type" }))
  .transform((d) => normaliseDays(d))

export const saveBookingSchema = z
  .object({
    class_id: z.string().uuid("Pick a class"),
    valid_from: isoDate,
    valid_until: isoDate.nullish().transform((v) => v ?? null),
    days: bookingDaysSchema,
    status: z.enum(BOOKING_STATUSES).default("active"),
    override_age_range: z.boolean().optional().default(false),
    override_reason: z.string().trim().max(500, "Keep the reason under 500 characters").optional(),
  })
  .superRefine((v, ctx) => {
    if (v.valid_until && v.valid_until < v.valid_from) {
      ctx.addIssue({ code: "custom", path: ["valid_until"], message: "The end date is before the start date" })
    }
    if (v.status !== "ended" && bookedDays(v.days).length === 0) {
      ctx.addIssue({ code: "custom", path: ["days"], message: "Book at least one day" })
    }
    if (v.status === "ended" && !v.valid_until) {
      ctx.addIssue({ code: "custom", path: ["valid_until"], message: "An ended booking needs an end date" })
    }
    if (v.override_age_range && (!v.override_reason || v.override_reason.length < 5)) {
      ctx.addIssue({ code: "custom", path: ["override_reason"], message: "Give a reason for overriding the age range (at least 5 characters)" })
    }
  })

export type SaveBookingInput = z.infer<typeof saveBookingSchema>
