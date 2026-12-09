// Shared display helpers: avatars, names, dates, ages, numbers and money.
// Use these instead of writing local fmtDate/fmtMoney/initials functions in each file.
// Everything here is pure (no hooks, no JSX), so it works in server and client components alike.

// ── Avatars & names ────────────────────────────────────────────────────────

export const AVATAR_COLORS = [
  "#F87171",
  "#60A5FA",
  "#34D399",
  "#FBBF24",
  "#A78BFA",
  "#F472B6",
]

export function avatarColor(id: string) {
  let n = 0
  for (const c of id) n += c.charCodeAt(0)
  return AVATAR_COLORS[n % AVATAR_COLORS.length]
}

/** Initials from a first and last name: ("Diana", "Castellanos") → "DC". */
export function initials(name: string | null | undefined, lastname: string | null | undefined) {
  return `${name?.[0] ?? ""}${lastname?.[0] ?? ""}`.toUpperCase()
}

/** Initials from a full name, first and last word: "Diana Ruiz Castellanos" → "DC". */
export function initialsFromName(fullName: string | null | undefined, fallback = "?") {
  const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return fallback
  const first = parts[0][0]
  const last = parts.length > 1 ? parts[parts.length - 1][0] : ""
  return `${first}${last}`.toUpperCase()
}

// ── Dates ──────────────────────────────────────────────────────────────────
// Stored dates are ISO ("2021-06-05", or timestamps). The numeric format shown to people is dd/mm/yyyy.

export type DateLike = string | number | Date | null | undefined

/**
 * Turns a stored value into a Date, or null when empty/invalid. Date-only strings ("2021-06-05")
 * become local midnight, so they never shift a day because of the timezone.
 */
export function toDate(value: DateLike): Date | null {
  if (value === null || value === undefined || value === "") return null
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value
  if (typeof value === "string") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  }
  const d = new Date(value)
  return isNaN(d.getTime()) ? null : d
}

const pad2 = (n: number) => String(n).padStart(2, "0")

function localeDate(value: DateLike, options: Intl.DateTimeFormatOptions, fallback: string) {
  const d = toDate(value)
  return d ? d.toLocaleDateString("en-US", options) : fallback
}

/** "05/06/2021" (dd/mm/yyyy). The standard numeric date, used for birthdates. */
export function formatDate(value: DateLike, fallback = "—") {
  const d = toDate(value)
  return d ? `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}` : fallback
}

/** "Jun 5" */
export function formatDateShort(value: DateLike, fallback = "—") {
  return localeDate(value, { month: "short", day: "numeric" }, fallback)
}

/** "Jun 5, 2021" */
export function formatDateMedium(value: DateLike, fallback = "—") {
  return localeDate(value, { month: "short", day: "numeric", year: "numeric" }, fallback)
}

/** "June 5, 2021" */
export function formatDateLong(value: DateLike, fallback = "—") {
  return localeDate(value, { month: "long", day: "numeric", year: "numeric" }, fallback)
}

/** "Mon, Jun 5" */
export function formatDateWithWeekday(value: DateLike, fallback = "—") {
  return localeDate(value, { weekday: "short", month: "short", day: "numeric" }, fallback)
}

/** "Jun 2021" */
export function formatMonthYear(value: DateLike, fallback = "—") {
  return localeDate(value, { month: "short", year: "numeric" }, fallback)
}

/** "Jun 5 – Jun 9", or just "Jun 5" when both ends are the same day. */
export function formatDateRange(start: DateLike, end: DateLike, fallback = "—") {
  const a = formatDateShort(start, ""), b = formatDateShort(end, "")
  if (!a && !b) return fallback
  return !b || a === b ? a : !a ? b : `${a} – ${b}`
}

/** "14:30" (24-hour) from a timestamp. */
export function formatTime(value: DateLike, fallback = "—") {
  const d = toDate(value)
  return d ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}` : fallback
}

/** "Jun 5, 2021, 14:30" */
export function formatDateTime(value: DateLike, fallback = "—") {
  const d = toDate(value)
  return d ? `${formatDateMedium(d)}, ${formatTime(d)}` : fallback
}

/** A time of day stored as "08:30:00" → "08:30". */
export function formatClockTime(time: string | null | undefined, fallback = "—") {
  return time ? time.slice(0, 5) : fallback
}

/** "just now", "5m ago", "3h ago", "2d ago" */
export function timeAgo(value: DateLike, fallback = "—") {
  const d = toDate(value)
  if (!d) return fallback
  const mins = Math.floor((Date.now() - d.getTime()) / 60000)
  if (mins < 1) return "just now"
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

// ── Date input conversion (used by DateInput) ──────────────────────────────

/** ISO "2021-06-05" (or a timestamp starting with it) → "05/06/2021"; anything else → "". */
export function isoToDisplay(iso: string | null | undefined): string {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ""
}

/** "05/06/2021" → ISO "2021-06-05"; incomplete or impossible dates (e.g. 31/02/2021) → "". */
export function displayToIso(text: string): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim())
  if (!m) return ""
  const [, dd, mm, yyyy] = m
  const d = Number(dd), mo = Number(mm), y = Number(yyyy)
  if (y < 1900 || y > 2100) return ""
  const date = new Date(Date.UTC(y, mo - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return ""
  return `${yyyy}-${mm}-${dd}`
}

// ── Ages ───────────────────────────────────────────────────────────────────

/** Whole months since the birthdate, or null when unknown or in the future. */
export function ageInMonths(dob: DateLike): number | null {
  const d = toDate(dob)
  if (!d) return null
  const now = new Date()
  let months = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth())
  if (now.getDate() < d.getDate()) months--
  return months < 0 ? null : months
}

/** Whole years since the birthdate, or null when unknown. */
export function ageYears(dob: DateLike): number | null {
  const m = ageInMonths(dob)
  return m === null ? null : Math.floor(m / 12)
}

/** Compact age: "4y 6m", "4y", "8m". */
export function formatAge(dob: DateLike, fallback = "—") {
  const m = ageInMonths(dob)
  if (m === null) return fallback
  const y = Math.floor(m / 12), r = m % 12
  if (y === 0) return `${r}m`
  return r ? `${y}y ${r}m` : `${y}y`
}

/** Spelled-out age: "4 yr 6 mo", "4 yr", "8 mo". */
export function formatAgeLong(dob: DateLike, fallback = "") {
  const m = ageInMonths(dob)
  if (m === null) return fallback
  const y = Math.floor(m / 12), r = m % 12
  if (y === 0) return `${r} mo`
  return r ? `${y} yr ${r} mo` : `${y} yr`
}

// ── Numbers & money ────────────────────────────────────────────────────────

type NumberLike = number | string | null | undefined

/** "1,234" or, with decimals, "1,234.50". */
export function formatNumber(value: NumberLike, decimals = 0, fallback = "—") {
  if (value === null || value === undefined || value === "") return fallback
  const n = Number(value)
  if (!isFinite(n)) return fallback
  return n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

/** Money with an optional currency symbol: (1234.5, "$") → "$1,234.50"; (1234.5, null, 0) → "1,235". */
export function formatMoney(value: NumberLike, symbol: string | null = "", decimals = 2, fallback = "—") {
  const amount = formatNumber(value, decimals, "")
  return amount ? `${symbol ?? ""}${amount}` : fallback
}

/** "820 KB", "2.1 MB" */
export function formatFileSize(bytes: number | null | undefined, fallback = "—") {
  if (bytes === null || bytes === undefined || !isFinite(bytes)) return fallback
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
