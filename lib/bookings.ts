// Weekday places: pure helpers shared by the booking service, the forecast, the enrollment
// pipeline and the UI. No I/O. The SQL function save_kid_booking() repeats the capacity rule
// (checkWeekdayCapacity) under a lock — keep the two in step.

/** Same keys as classes.schedule. */
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const
export type Weekday = typeof WEEKDAYS[number]
export const WEEKDAY_SHORT: Record<Weekday, string> = {
  Monday: "Mon", Tuesday: "Tue", Wednesday: "Wed", Thursday: "Thu", Friday: "Fri", Saturday: "Sat", Sunday: "Sun",
}

export const BOOKING_DAY_VALUES = ["full", "half_am", "half_pm", "none"] as const
export type BookingDayValue = typeof BOOKING_DAY_VALUES[number]
export const BOOKING_DAY_LABELS: Record<BookingDayValue, string> = {
  full: "Full day", half_am: "Morning", half_pm: "Afternoon", none: "—",
}

/** weekday → value; missing weekdays mean 'none'. */
export type BookingDays = Partial<Record<Weekday, BookingDayValue>>

export type DayUnits = { full: number; half_am: number; half_pm: number; full_week_units: number }
export const DEFAULT_DAY_UNITS: DayUnits = { full: 1, half_am: 0.5, half_pm: 0.5, full_week_units: 5 }

export function dayValue(days: BookingDays | null | undefined, day: Weekday): BookingDayValue {
  const v = days?.[day]
  return v && (BOOKING_DAY_VALUES as readonly string[]).includes(v) ? v : "none"
}

/** All seven weekdays, missing ones as 'none' (the shape stored in kid_bookings.days). */
export function normaliseDays(days: BookingDays | null | undefined): Record<Weekday, BookingDayValue> {
  return Object.fromEntries(WEEKDAYS.map((d) => [d, dayValue(days, d)])) as Record<Weekday, BookingDayValue>
}

export function bookedDays(days: BookingDays | null | undefined): Weekday[] {
  return WEEKDAYS.filter((d) => dayValue(days, d) !== "none")
}

/** Care percentage = sum of day units ÷ full-week units × 100, one decimal. */
export function carePercentage(days: BookingDays | null | undefined, units: DayUnits = DEFAULT_DAY_UNITS): number {
  const sum = WEEKDAYS.reduce((acc, d) => {
    const v = dayValue(days, d)
    return acc + (v === "none" ? 0 : units[v])
  }, 0)
  if (units.full_week_units <= 0) return 0
  return Math.round((sum / units.full_week_units) * 1000) / 10
}

/** Weekdays the class is open (classes.schedule keys); Monday–Friday if it has no schedule. */
export function scheduleWeekdays(schedule: Record<string, unknown> | null | undefined): Weekday[] {
  if (!schedule || typeof schedule !== "object" || Object.keys(schedule).length === 0) {
    return ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
  }
  return WEEKDAYS.filter((d) => d in schedule)
}

/** Every open weekday of the class 'full' (the default for a new booking). */
export function fullDaysFor(schedule: Record<string, unknown> | null | undefined): Record<Weekday, BookingDayValue> {
  const open = new Set(scheduleWeekdays(schedule))
  return Object.fromEntries(WEEKDAYS.map((d) => [d, open.has(d) ? "full" : "none"])) as Record<Weekday, BookingDayValue>
}

/** "Mon full, Tue morning, Thu afternoon" (contract {{days}} and lists). */
export function describeDays(days: BookingDays | null | undefined, style: "short" | "long" = "short"): string {
  const parts = bookedDays(days).map((d) => {
    const v = dayValue(days, d)
    const name = style === "short" ? WEEKDAY_SHORT[d] : d
    const what = v === "full" ? (style === "short" ? "full" : "full day") : v === "half_am" ? "morning" : "afternoon"
    return `${name} ${what}`
  })
  return parts.length ? parts.join(", ") : "No days"
}

/** A full day takes a morning and an afternoon place; a half day one of them. */
export function slots(v: BookingDayValue): { am: number; pm: number } {
  return { am: v === "full" || v === "half_am" ? 1 : 0, pm: v === "full" || v === "half_pm" ? 1 : 0 }
}

// ── Occupancy ────────────────────────────────────────────────────────────────────────────────

export type BookingSpan = {
  kid_id: string
  valid_from: string        // YYYY-MM-DD
  valid_until: string | null
  days: BookingDays
}

export function coversDate(b: { valid_from: string; valid_until: string | null }, date: string): boolean {
  return b.valid_from <= date && (b.valid_until === null || b.valid_until >= date)
}

export function overlapsPeriod(b: { valid_from: string; valid_until: string | null }, from: string, until: string | null): boolean {
  return (until === null || b.valid_from <= until) && (b.valid_until === null || b.valid_until >= from)
}

/** Places taken on one weekday at one date: max(morning, afternoon), plus both halves. */
export function occupancyAt(bookings: BookingSpan[], day: Weekday, date: string): { am: number; pm: number; places: number } {
  let am = 0
  let pm = 0
  for (const b of bookings) {
    if (!coversDate(b, date)) continue
    const s = slots(dayValue(b.days, day))
    am += s.am
    pm += s.pm
  }
  return { am, pm, places: Math.max(am, pm) }
}

/**
 * Highest occupancy of one weekday over a period. Occupancy only rises when a booking starts, so
 * checking the period start and every booking start inside it is exact.
 */
export function peakOccupancy(bookings: BookingSpan[], day: Weekday, from: string, until: string | null): { am: number; pm: number; places: number; at: string } {
  const dates = new Set([from])
  for (const b of bookings) if (b.valid_from > from && (until === null || b.valid_from <= until)) dates.add(b.valid_from)
  let am = 0
  let pm = 0
  let places = 0
  let peakAt = from
  for (const at of [...dates].sort()) {
    const o = occupancyAt(bookings, day, at)
    am = Math.max(am, o.am)
    pm = Math.max(pm, o.pm)
    if (o.places > places) { places = o.places; peakAt = at }
  }
  return { am, pm, places, at: peakAt }
}

export type CapacityConflict = { weekday: Weekday; date: string; booked: number; capacity: number; half: "am" | "pm" }
export type CapacityCheck = { ok: true } | { ok: false; conflicts: CapacityConflict[] }

/**
 * May this booking be added to the class? Checks every weekday it books against the class's
 * other active bookings (the child's own bookings are left out: they are replaced). Per weekday
 * and per half day, the places taken may never exceed the capacity on any date of the period.
 */
export function checkWeekdayCapacity(args: {
  capacity: number
  existing: BookingSpan[]
  booking: { kid_id: string; valid_from: string; valid_until: string | null; days: BookingDays }
}): CapacityCheck {
  const { capacity, booking } = args
  const others = args.existing.filter((b) => b.kid_id !== booking.kid_id && overlapsPeriod(b, booking.valid_from, booking.valid_until))
  const conflicts: CapacityConflict[] = []
  for (const day of bookedDays(booking.days)) {
    const own = slots(dayValue(booking.days, day))
    const dates = new Set([booking.valid_from])
    for (const b of others) {
      if (b.valid_from > booking.valid_from && (booking.valid_until === null || b.valid_from <= booking.valid_until)) dates.add(b.valid_from)
    }
    for (const at of [...dates].sort()) {
      const o = occupancyAt(others, day, at)
      if (own.am && o.am + 1 > capacity) { conflicts.push({ weekday: day, date: at, booked: o.am, capacity, half: "am" }); break }
      if (own.pm && o.pm + 1 > capacity) { conflicts.push({ weekday: day, date: at, booked: o.pm, capacity, half: "pm" }); break }
    }
  }
  return conflicts.length ? { ok: false, conflicts } : { ok: true }
}

/** "Full on Tue, Thu" — for an error message. */
export function describeConflicts(conflicts: CapacityConflict[]): string {
  return [...new Set(conflicts.map((c) => c.weekday))].join(", ")
}
