import { describe, it, expect } from "vitest"
import {
  carePercentage, checkWeekdayCapacity, describeDays, fullDaysFor, occupancyAt, peakOccupancy,
  type BookingDays, type BookingSpan,
} from "@/lib/bookings"
import { saveBookingSchema, bookingDaysSchema } from "@/app/api/modules/kid_bookings/kid_bookings.validation"

const span = (kid: string, days: BookingDays, from = "2027-01-01", until: string | null = null): BookingSpan =>
  ({ kid_id: kid, valid_from: from, valid_until: until, days })
const check = (capacity: number, existing: BookingSpan[], days: BookingDays, from = "2027-01-01", until: string | null = null, kid = "new") =>
  checkWeekdayCapacity({ capacity, existing, booking: { kid_id: kid, valid_from: from, valid_until: until, days } })

describe("per-weekday capacity", () => {
  it("allows a booking while every booked weekday has a free place", () => {
    const existing = [span("a", { Monday: "full", Tuesday: "full" }), span("b", { Monday: "full" })]
    expect(check(3, existing, { Monday: "full", Tuesday: "full" })).toEqual({ ok: true })
  })

  it("blocks only the weekdays that are full, one conflict per weekday", () => {
    const existing = [span("a", { Tuesday: "full", Thursday: "full" }), span("b", { Tuesday: "full", Thursday: "full" })]
    const res = check(2, existing, { Monday: "full", Tuesday: "full", Thursday: "full" })
    expect(res.ok).toBe(false)
    if (res.ok) return
    expect(res.conflicts.map((c) => c.weekday)).toEqual(["Tuesday", "Thursday"])
    expect(res.conflicts[0]).toMatchObject({ booked: 2, capacity: 2 })
  })

  it("treats weekdays independently: a full Monday does not block Wednesday", () => {
    const existing = [span("a", { Monday: "full" }), span("b", { Monday: "full" })]
    expect(check(2, existing, { Wednesday: "full", Friday: "full" })).toEqual({ ok: true })
    expect(check(2, existing, { Monday: "full" }).ok).toBe(false)
  })

  it("lets a morning and an afternoon share one place", () => {
    const existing = [span("a", { Monday: "half_am" })]
    expect(check(1, existing, { Monday: "half_pm" })).toEqual({ ok: true })
    expect(check(1, existing, { Monday: "half_am" }).ok).toBe(false)
    expect(check(1, existing, { Monday: "full" })).toMatchObject({ ok: false, conflicts: [{ weekday: "Monday", half: "am" }] })
  })

  it("ignores bookings that end before the new one starts", () => {
    const existing = [span("a", { Monday: "full" }, "2026-01-01", "2026-12-31")]
    expect(check(1, existing, { Monday: "full" }, "2027-01-01")).toEqual({ ok: true })
  })

  it("ignores bookings that start after an end-dated new booking ends", () => {
    const existing = [span("a", { Monday: "full" }, "2027-08-01")]
    expect(check(1, existing, { Monday: "full" }, "2027-01-01", "2027-07-31")).toEqual({ ok: true })
  })

  it("counts a booking that starts later inside the period, and reports the date it fills up", () => {
    const existing = [span("a", { Monday: "full" }, "2027-03-01")]
    const res = check(1, existing, { Monday: "full" }, "2027-01-01")
    expect(res).toMatchObject({ ok: false, conflicts: [{ weekday: "Monday", date: "2027-03-01" }] })
  })

  it("does not count the child's own bookings (they are replaced)", () => {
    const existing = [span("kid", { Monday: "full" })]
    expect(check(1, existing, { Monday: "full" }, "2027-02-01", null, "kid")).toEqual({ ok: true })
  })

  it("days booked 'none' need no place", () => {
    const existing = [span("a", { Monday: "full" })]
    expect(check(1, existing, { Monday: "none", Tuesday: "full" })).toEqual({ ok: true })
  })

  it("a zero-capacity class takes nobody", () => {
    expect(check(0, [], { Monday: "half_pm" }).ok).toBe(false)
  })
})

describe("occupancy", () => {
  const bookings = [
    span("a", { Monday: "full" }),
    span("b", { Monday: "half_am" }),
    span("c", { Monday: "half_pm" }, "2027-02-01"),
    span("d", { Monday: "full" }, "2027-01-01", "2027-01-31"),
  ]
  it("counts places per half day and takes the larger half", () => {
    expect(occupancyAt(bookings, "Monday", "2027-01-15")).toEqual({ am: 3, pm: 2, places: 3 })
    expect(occupancyAt(bookings, "Monday", "2027-02-15")).toEqual({ am: 2, pm: 2, places: 2 })
    expect(occupancyAt(bookings, "Tuesday", "2027-01-15").places).toBe(0)
  })
  it("finds the peak over a period", () => {
    expect(peakOccupancy(bookings, "Monday", "2027-01-01", "2027-03-31")).toMatchObject({ places: 3, at: "2027-01-01" })
    expect(peakOccupancy(bookings, "Monday", "2027-02-01", "2027-02-28")).toMatchObject({ places: 2 })
  })
})

describe("care percentage and day units", () => {
  it("uses the default units: full = 1, half = 0.5, week = 5", () => {
    expect(carePercentage({ Monday: "full", Tuesday: "full", Wednesday: "full", Thursday: "full", Friday: "full" })).toBe(100)
    expect(carePercentage({ Monday: "full", Tuesday: "full", Wednesday: "half_am" })).toBe(50)
    expect(carePercentage({})).toBe(0)
  })
  it("follows the tenant's day units", () => {
    const units = { full: 1, half_am: 0.6, half_pm: 0.4, full_week_units: 4 }
    expect(carePercentage({ Monday: "full", Tuesday: "half_am", Wednesday: "half_pm" }, units)).toBe(50)
  })
  it("books every open weekday of a class as full by default", () => {
    expect(fullDaysFor({ Monday: {}, Wednesday: {} })).toMatchObject({ Monday: "full", Tuesday: "none", Wednesday: "full" })
    expect(describeDays(fullDaysFor(null))).toBe("Mon full, Tue full, Wed full, Thu full, Fri full")
  })
})

describe("booking validation", () => {
  const CLASS = "33333333-3333-4333-8333-333333333333"
  it("fills missing weekdays with 'none' and rejects unknown values", () => {
    expect(bookingDaysSchema.parse({ Monday: "full" })).toMatchObject({ Monday: "full", Sunday: "none" })
    expect(bookingDaysSchema.safeParse({ Monday: "double" }).success).toBe(false)
    expect(bookingDaysSchema.safeParse({ Funday: "full" }).success).toBe(false)
  })
  it("needs at least one day, an end after the start, and an end date when ended", () => {
    const base = { class_id: CLASS, valid_from: "2027-01-01", days: { Monday: "full" } }
    expect(saveBookingSchema.safeParse(base).success).toBe(true)
    expect(saveBookingSchema.safeParse({ ...base, days: {} }).success).toBe(false)
    expect(saveBookingSchema.safeParse({ ...base, valid_until: "2026-12-31" }).success).toBe(false)
    expect(saveBookingSchema.safeParse({ ...base, status: "ended" }).success).toBe(false)
    expect(saveBookingSchema.safeParse({ ...base, status: "ended", valid_until: "2027-06-30" }).success).toBe(true)
  })
  it("needs a reason for an age-range override", () => {
    const base = { class_id: CLASS, valid_from: "2027-01-01", days: { Monday: "full" }, override_age_range: true }
    expect(saveBookingSchema.safeParse(base).success).toBe(false)
    expect(saveBookingSchema.safeParse({ ...base, override_reason: "Twin of a child in the class" }).success).toBe(true)
  })
})
