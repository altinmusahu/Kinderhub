// Wall-clock time in the Kita's time zone. Shifts are stored as timestamptz; rosters, ratios and
// check-ins are read and entered as Swiss local time (CET/CEST), whatever the server runs in.

export const KITA_TIME_ZONE = "Europe/Zurich"

const formatters = new Map<string, Intl.DateTimeFormat>()
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    })
    formatters.set(tz, f)
  }
  return f
}

function parts(ms: number, tz: string) {
  const p = Object.fromEntries(formatter(tz).formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), h: Number(p.hour) % 24, mi: Number(p.minute), s: Number(p.second) }
}

/** Offset of `tz` from UTC at this instant, in minutes (Zurich: +60 winter, +120 summer). */
export function offsetMinutes(ms: number, tz = KITA_TIME_ZONE): number {
  const p = parts(ms, tz)
  return Math.round((Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000) / 60000)
}

/** "HH:MM" → minutes after midnight. */
export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number)
  return h * 60 + (m || 0)
}

/** Minutes after midnight → "HH:MM". */
export function formatMinutes(min: number): string {
  const h = Math.floor(min / 60)
  const m = min % 60
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`
}

/** Local date + "HH:MM" in the Kita's zone → UTC instant. */
export function localToUtc(date: string, hhmm: string, tz = KITA_TIME_ZONE): Date {
  const [y, mo, d] = date.split("-").map(Number)
  const guess = Date.UTC(y, mo - 1, d) + toMinutes(hhmm) * 60000
  let ms = guess - offsetMinutes(guess, tz) * 60000
  // Around a DST change the offset at the result can differ from the guess's: one correction.
  const again = guess - offsetMinutes(ms, tz) * 60000
  if (again !== ms) ms = again
  return new Date(ms)
}

/** UTC instant → local date (YYYY-MM-DD) and minutes after local midnight. */
export function toLocal(value: string | Date, tz = KITA_TIME_ZONE): { date: string; minutes: number } {
  const ms = typeof value === "string" ? Date.parse(value) : value.getTime()
  const p = parts(ms, tz)
  return { date: `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`, minutes: p.h * 60 + p.mi }
}

/** Today's local date in the Kita's zone. */
export function localToday(now = new Date(), tz = KITA_TIME_ZONE): string {
  return toLocal(now, tz).date
}

/** YYYY-MM-DD + n days (calendar arithmetic, no time zone involved). */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return t.toISOString().slice(0, 10)
}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const
/** Weekday name of a calendar date. */
export function weekdayOf(date: string): (typeof WEEKDAY_NAMES)[number] {
  const [y, m, d] = date.split("-").map(Number)
  return WEEKDAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
}

/** Monday of the week containing `date`. */
export function mondayOf(date: string): string {
  const [y, m, d] = date.split("-").map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return addDays(date, dow === 0 ? -6 : 1 - dow)
}
