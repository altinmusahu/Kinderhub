import {
  WEEKDAYS, dayValue, overlapsPeriod, peakOccupancy, scheduleWeekdays,
  type BookingDays, type BookingSpan, type Weekday,
} from "./bookings"

// Pure: class × weekday × month occupancy from kid_bookings, plus the pipeline layer
// (enquiries offered / contract sent). Used by /dashboard/classes/forecast and its drill-down.

export type ForecastMonth = { key: string; label: string; from: string; until: string }

export type ForecastClass = { id: string; name: string; capacity: number; weekdays: Weekday[] }

export type ForecastBooking = BookingSpan & { booking_id: string; class_id: string; kid_name: string }

export type ForecastPipelineEntry = {
  id: string
  kid_id: string
  kid_name: string
  class_id: string | null
  stage: string
  desired_start_date: string | null
  desired_days: BookingDays | null
}

export type ForecastCell = {
  /** Peak places taken in the month (a half day counts in its half; max of mornings/afternoons). */
  places: number
  am: number
  pm: number
  capacity: number
  /** Enquiries in offered / contract_sent wanting this day, starting by the end of the month. */
  pipeline: number
}

export type ForecastRow = {
  cls: ForecastClass
  /** cells[weekday][monthKey] */
  cells: Partial<Record<Weekday, Record<string, ForecastCell>>>
}

const MONTH_LABEL = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

function iso(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`
}

/** The next `count` calendar months; the first one starts today. */
export function forecastMonths(today: string, count = 12): ForecastMonth[] {
  const [y0, m0] = today.split("-").map(Number)
  const out: ForecastMonth[] = []
  for (let i = 0; i < count; i++) {
    const y = y0 + Math.floor((m0 - 1 + i) / 12)
    const m = (m0 - 1 + i) % 12
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
    out.push({
      key: iso(y, m, 1).slice(0, 7),
      label: `${MONTH_LABEL[m]} ${String(y).slice(2)}`,
      from: i === 0 ? today : iso(y, m, 1),
      until: iso(y, m, last),
    })
  }
  return out
}

/** Bookings of this class with this weekday booked at some point in the month. */
export function bookingsInCell(bookings: ForecastBooking[], classId: string, day: Weekday, month: ForecastMonth): ForecastBooking[] {
  return bookings.filter((b) =>
    b.class_id === classId && dayValue(b.days, day) !== "none" && overlapsPeriod(b, month.from, month.until))
}

/**
 * Pipeline entries for this class and weekday that could start by the end of the month.
 * An entry without a class counts for no class (it shows in the enrollment board instead);
 * an entry without days wants every day; one without a start date counts from now.
 */
export function pipelineInCell(entries: ForecastPipelineEntry[], classId: string, day: Weekday, month: ForecastMonth): ForecastPipelineEntry[] {
  return entries.filter((e) => {
    if (e.class_id !== classId) return false
    if (e.desired_start_date && e.desired_start_date > month.until) return false
    const wanted = e.desired_days && Object.values(e.desired_days).some((v) => v && v !== "none")
    return !wanted || dayValue(e.desired_days, day) !== "none"
  })
}

export function buildForecast(
  classes: ForecastClass[], bookings: ForecastBooking[], pipeline: ForecastPipelineEntry[], months: ForecastMonth[],
): ForecastRow[] {
  return classes.map((cls) => {
    const own = bookings.filter((b) => b.class_id === cls.id)
    const cells: ForecastRow["cells"] = {}
    for (const day of cls.weekdays) {
      const byMonth: Record<string, ForecastCell> = {}
      for (const m of months) {
        const peak = peakOccupancy(own, day, m.from, m.until)
        byMonth[m.key] = {
          places: peak.places, am: peak.am, pm: peak.pm, capacity: cls.capacity,
          pipeline: pipelineInCell(pipeline, cls.id, day, m).length,
        }
      }
      cells[day] = byMonth
    }
    return { cls, cells }
  })
}

export function toForecastClass(c: { id: string; name: string; capacity: number; schedule: Record<string, unknown> | null }): ForecastClass {
  return { id: c.id, name: c.name, capacity: c.capacity, weekdays: scheduleWeekdays(c.schedule) }
}

export { WEEKDAYS }
