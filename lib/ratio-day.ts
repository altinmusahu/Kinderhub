// Pure: one class (or location) day → ratio slots, from plain rows. The ratio service loads the
// rows; tests call this directly.

import { dayValue, scheduleWeekdays, type BookingDays, type Weekday } from "./bookings"
import {
  ageInMonthsOn, bandsFor, bookedInterval, computeDay, shiftIntervals, summarise,
  type ChildPresence, type DaySummary, type Qualification, type RatioRules, type RatioSlot, type StaffPresence,
} from "./ratio-engine"
import { toLocal, toMinutes, weekdayOf } from "./zurich-time"

export type RatioMode = "planned" | "actual" | "live"

export type DayClass = { id: string; name: string; location_id: string | null; schedule: Record<string, unknown> | null }
export type DayBooking = {
  kid_id: string; class_id: string; valid_from: string; valid_until: string | null; days: BookingDays
  date_of_birth: string | null; kid_name?: string
}
export type DayAttendance = {
  kid_id: string; class_id: string; date: string; check_in: string | null; check_out: string | null; status: string | null
  date_of_birth: string | null; kid_name?: string
}
export type DayShift = {
  user_id: string; class_id: string | null; location_id: string; starts_at: string; ends_at: string; break_minutes: number
  status: string; user_name?: string
}
export type DayStaffInfo = { qualification: Qualification | null; counts_toward_ratio: boolean }

export type RatioDay = {
  date: string
  weekday: Weekday
  opens: number
  closes: number
  mode: RatioMode
  slots: RatioSlot[]
  summary: DaySummary
}

/** Opening hours of a class on a date, or null when it's closed that weekday. */
export function hoursOn(cls: DayClass, date: string, rules: RatioRules): { opens: number; closes: number } | null {
  const day = weekdayOf(date) as Weekday
  if (!scheduleWeekdays(cls.schedule).includes(day)) return null
  const entry = (cls.schedule?.[day] ?? null) as { opens?: string; closes?: string } | null
  const opens = toMinutes(entry?.opens || rules.default_hours.opens)
  const closes = toMinutes(entry?.closes || rules.default_hours.closes)
  return closes > opens ? { opens, closes } : null
}

/** Children booked for this class on this date (active bookings), with their half-day times. */
export function plannedChildren(bookings: DayBooking[], classIds: string[], date: string, opens: number, closes: number, rules: RatioRules): ChildPresence[] {
  const day = weekdayOf(date) as Weekday
  return bookings
    .filter((b) => classIds.includes(b.class_id) && b.valid_from <= date && (b.valid_until === null || b.valid_until >= date))
    .map((b) => ({
      kid_id: b.kid_id, name: b.kid_name, age_months: ageInMonthsOn(b.date_of_birth, date),
      intervals: bookedInterval(dayValue(b.days, day), opens, closes, rules.half_day),
    }))
    .filter((c) => c.intervals.length > 0)
}

/** Children checked in on this date; one still checked in is counted until closing. */
export function actualChildren(rows: DayAttendance[], classIds: string[], date: string, closes: number): ChildPresence[] {
  return rows
    .filter((r) => classIds.includes(r.class_id) && r.date === date && r.check_in && r.status !== "absent")
    .map((r) => {
      const from = toLocal(r.check_in as string).minutes
      const to = r.check_out ? toLocal(r.check_out).minutes : closes
      return { kid_id: r.kid_id, name: r.kid_name, age_months: ageInMonthsOn(r.date_of_birth, date), intervals: to > from ? [{ from, to }] : [] }
    })
    .filter((c) => c.intervals.length > 0)
}

/** Staff on shift on this date (not cancelled), minus breaks. `classIds` null = the whole location. */
export function staffOnShift(
  shifts: DayShift[], date: string, scope: { classIds: string[] } | { locationId: string },
  info: (userId: string) => DayStaffInfo,
): StaffPresence[] {
  return shifts
    .filter((s) => s.status !== "cancelled" && toLocal(s.starts_at).date === date)
    .filter((s) => ("classIds" in scope ? !!s.class_id && scope.classIds.includes(s.class_id) : s.location_id === scope.locationId))
    .map((s) => {
      const from = toLocal(s.starts_at).minutes
      const end = toLocal(s.ends_at)
      const to = end.date === date ? end.minutes : 24 * 60
      const i = info(s.user_id)
      return {
        user_id: s.user_id, name: s.user_name, qualification: i.qualification, counts_toward_ratio: i.counts_toward_ratio,
        intervals: shiftIntervals(from, to, s.break_minutes),
      }
    })
}

/**
 * One class day. planned = booked children; actual = checked-in children; live = actual up to
 * `nowMinutes`, planned after it.
 */
export function classDay(args: {
  cls: DayClass; date: string; mode: RatioMode; rules: RatioRules
  bookings: DayBooking[]; attendance: DayAttendance[]; shifts: DayShift[]
  staffInfo: (userId: string) => DayStaffInfo; nowMinutes?: number
}): RatioDay | null {
  const hours = hoursOn(args.cls, args.date, args.rules)
  if (!hours) return null
  const bands = bandsFor(args.rules, args.cls.location_id)
  const staff = staffOnShift(args.shifts, args.date, { classIds: [args.cls.id] }, args.staffInfo)
  const run = (children: ChildPresence[]) => computeDay({ ...hours, children, staff, rules: args.rules, bands })
  let slots: RatioSlot[]
  if (args.mode === "planned") {
    slots = run(plannedChildren(args.bookings, [args.cls.id], args.date, hours.opens, hours.closes, args.rules))
  } else if (args.mode === "actual") {
    slots = run(actualChildren(args.attendance, [args.cls.id], args.date, hours.closes))
  } else {
    const now = args.nowMinutes ?? 0
    const actual = run(actualChildren(args.attendance, [args.cls.id], args.date, hours.closes))
    const planned = run(plannedChildren(args.bookings, [args.cls.id], args.date, hours.opens, hours.closes, args.rules))
    slots = actual.map((s, i) => (s.from <= now ? s : planned[i]))
  }
  return { date: args.date, weekday: weekdayOf(args.date) as Weekday, ...hours, mode: args.mode, slots, summary: summarise(slots) }
}

/**
 * A whole location on one day (planned): every class's children against every staff member on
 * shift there, floaters included. Used for the roster heat strip.
 */
export function locationDay(args: {
  locationId: string; classes: DayClass[]; date: string; rules: RatioRules
  bookings: DayBooking[]; shifts: DayShift[]; staffInfo: (userId: string) => DayStaffInfo
}): RatioDay | null {
  const open = args.classes
    .map((c) => ({ c, h: hoursOn(c, args.date, args.rules) }))
    .filter((x): x is { c: DayClass; h: { opens: number; closes: number } } => x.h !== null)
  if (!open.length) return null
  const opens = Math.min(...open.map((x) => x.h.opens))
  const closes = Math.max(...open.map((x) => x.h.closes))
  const children = open.flatMap((x) => plannedChildren(args.bookings, [x.c.id], args.date, x.h.opens, x.h.closes, args.rules))
  const staff = staffOnShift(args.shifts, args.date, { locationId: args.locationId }, args.staffInfo)
  const slots = computeDay({ opens, closes, children, staff, rules: args.rules, bands: bandsFor(args.rules, args.locationId) })
  return { date: args.date, weekday: weekdayOf(args.date) as Weekday, opens, closes, mode: "planned", slots, summary: summarise(slots) }
}
