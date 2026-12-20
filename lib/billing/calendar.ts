// Calendar helpers shared by the monthly run, subsidies and the place confirmation: which dates
// a booking covers, and how many day units that is (full 1, half 0.5 by default; booking.day_units).

import { scheduleWeekdays, type BookingDayValue, type DayUnits, type Weekday } from "@/lib/bookings"
import { addDays, weekdayOf } from "@/lib/zurich-time"

export type RunBooking = {
  id: string
  kid_id: string
  class_id: string
  valid_from: string
  valid_until: string | null
  days: Partial<Record<Weekday, BookingDayValue>>
  care_percentage: number
}

export type RunClass = { id: string; location_id: string | null; schedule: Record<string, unknown> | null }
export type MonthInfo = { month: string; start: string; end: string; label: string }

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

export function monthInfo(month: string): MonthInfo {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Use YYYY-MM")
  const [y, m] = month.split("-").map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { month, start: `${month}-01`, end: `${month}-${String(last).padStart(2, "0")}`, label: `${MONTHS[m - 1]} ${y}` }
}

export function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`
}

export function datesBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d)
  return out
}

/** Day units of a booked day value (full 1, half 0.5 by default; booking.day_units). */
export function unitsOf(v: BookingDayValue | undefined, units: DayUnits): number {
  return v === "full" ? units.full : v === "half_am" ? units.half_am : v === "half_pm" ? units.half_pm : 0
}

/** The booking's day value on each date of [from, to] the class is open and the booking covers. */
export function bookedDates(b: RunBooking, cls: RunClass | undefined, from: string, to: string): { date: string; value: BookingDayValue }[] {
  const open = new Set(scheduleWeekdays(cls?.schedule ?? null))
  const start = b.valid_from > from ? b.valid_from : from
  const end = b.valid_until && b.valid_until < to ? b.valid_until : to
  if (start > end) return []
  return datesBetween(start, end)
    .map((date) => ({ date, value: (b.days[weekdayOf(date) as Weekday] ?? "none") as BookingDayValue }))
    .filter((d) => d.value !== "none" && open.has(weekdayOf(d.date) as Weekday))
}

/** Booked day units in the month if the booking covered all of it (the pro-rata denominator). */
export function fullMonthUnits(b: RunBooking, cls: RunClass | undefined, m: MonthInfo, units: DayUnits): number {
  return bookedDates({ ...b, valid_from: m.start, valid_until: m.end }, cls, m.start, m.end).reduce((s, d) => s + unitsOf(d.value, units), 0)
}
