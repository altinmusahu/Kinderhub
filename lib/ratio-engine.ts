// Staff-to-child ratio engine. Pure: no I/O, no clock. The service loads classes, bookings,
// check-ins and shifts and turns them into presences; this file turns presences into 30-minute
// slots with a status. Rules come from tenant_settings 'ratio.rules'.
//
// Model
// - Each child falls into an age band (completed months on the day). It needs
//   weight ÷ children_per_staff of a staff member: a band "1 adult per 4 babies" is
//   children_per_staff 4, weight 1; the Swiss "a baby counts as 1.5 places, 1 adult per 5 places"
//   is children_per_staff 5, weight 1.5. Required staff = sum over the children present.
// - Each staff member on shift counts with the factor of their qualification level
//   (staff_factors; not set = factor of 'assistant', never as qualified), only if
//   work_tracking.counts_toward_ratio. A break is time off the floor.
// - A child counts in a slot if present for any part of it; a staff member only if on the floor
//   for the whole slot (both err on the safe side).
// - Status per slot: breach if staff < required, or (require_qualified) children are present and
//   nobody qualified is; tight if required ≥ tight_threshold × staff; ok otherwise; empty with
//   no children.

export const QUALIFICATION_LEVELS = ["qualified", "in_training", "assistant", "intern", "other"] as const
export type Qualification = typeof QUALIFICATION_LEVELS[number]
export const QUALIFICATION_LABELS: Record<Qualification, string> = {
  qualified: "Qualified (FaBe / HF)", in_training: "In training", assistant: "Assistant", intern: "Intern", other: "Other",
}

export const SLOT_MINUTES = 30

export type RatioBand = {
  label: string
  min_months: number
  /** Inclusive; null = no upper limit. */
  max_months: number | null
  children_per_staff: number
  weight: number
}

export type RatioRules = {
  bands: RatioBand[]
  /** Bands for one location instead of the default (e.g. a site with a different permit). */
  location_overrides: { location_id: string; bands: RatioBand[] }[]
  /** required ÷ staff at or above this is "tight". */
  tight_threshold: number
  /** Half days: a morning child stays until am_until, an afternoon child comes from pm_from. */
  half_day: { am_until: string; pm_from: string }
  staff_factors: Record<Qualification, number>
  /** At least one qualified staff member whenever children are present. */
  require_qualified: boolean
  /** Opening hours for a class day without times in classes.schedule. */
  default_hours: { opens: string; closes: string }
}

export type Interval = { from: number; to: number } // minutes after local midnight, `to` exclusive

export type ChildPresence = { kid_id: string; name?: string; age_months: number | null; intervals: Interval[] }
export type StaffPresence = {
  user_id: string
  name?: string
  qualification: Qualification | null
  counts_toward_ratio: boolean
  intervals: Interval[]
}

export type RatioStatus = "empty" | "ok" | "tight" | "breach"
export const STATUS_ORDER: Record<RatioStatus, number> = { empty: 0, ok: 1, tight: 2, breach: 3 }

export type RatioSlot = Interval & {
  children: number
  /** Sum of the children's weights ("places"). */
  weighted: number
  /** Staff needed (2 decimals). */
  required: number
  /** Staff counted (sum of factors). */
  staff: number
  qualified: number
  status: RatioStatus
  reason: string | null
  kid_ids: string[]
  user_ids: string[]
}

export type DaySummary = {
  status: RatioStatus
  open_minutes: number
  ok_minutes: number
  tight_minutes: number
  breach_minutes: number
  worst: RatioSlot | null
}

const EPS = 1e-9
const round2 = (n: number) => Math.round(n * 100) / 100

export function hhmm(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`
}
function minutes(t: string): number {
  const [h, m] = t.split(":").map(Number)
  return h * 60 + (m || 0)
}

/** Bands that apply at a location. */
export function bandsFor(rules: RatioRules, locationId: string | null | undefined): RatioBand[] {
  return rules.location_overrides.find((o) => o.location_id === locationId)?.bands ?? rules.bands
}

/** The child's band; unknown age → the most demanding band. */
export function bandFor(ageMonths: number | null, bands: RatioBand[]): RatioBand {
  if (ageMonths !== null) {
    const b = bands.find((x) => ageMonths >= x.min_months && (x.max_months === null || ageMonths <= x.max_months))
    if (b) return b
  }
  return bands.reduce((a, b) => (b.weight / b.children_per_staff > a.weight / a.children_per_staff ? b : a))
}

/** Staff needed for one child. */
export function staffNeeded(ageMonths: number | null, bands: RatioBand[]): number {
  const b = bandFor(ageMonths, bands)
  return b.weight / b.children_per_staff
}

/** 30-minute slots covering the opening hours (start rounded down, end rounded up). */
export function slotsFor(opens: number, closes: number, size = SLOT_MINUTES): Interval[] {
  const out: Interval[] = []
  for (let t = Math.floor(opens / size) * size; t < closes; t += size) out.push({ from: t, to: t + size })
  return out
}

/** When a booked child is there: full day, morning (until am_until) or afternoon (from pm_from). */
export function bookedInterval(
  value: "full" | "half_am" | "half_pm" | "none", opens: number, closes: number, halfDay: RatioRules["half_day"],
): Interval[] {
  if (value === "none") return []
  if (value === "full") return [{ from: opens, to: closes }]
  if (value === "half_am") return [{ from: opens, to: Math.min(closes, minutes(halfDay.am_until)) }].filter((i) => i.to > i.from)
  return [{ from: Math.max(opens, minutes(halfDay.pm_from)), to: closes }].filter((i) => i.to > i.from)
}

/**
 * A shift minus its break. The break sits in the middle of the shift, starting on the nearest
 * slot boundary (ties go later), and never outside the shift.
 */
export function shiftIntervals(from: number, to: number, breakMinutes: number, size = SLOT_MINUTES): Interval[] {
  if (to <= from) return []
  if (!breakMinutes || breakMinutes <= 0) return [{ from, to }]
  const b = Math.min(breakMinutes, to - from)
  const ideal = (from + to) / 2 - b / 2
  let start = Math.floor(ideal / size + 0.5) * size
  start = Math.min(Math.max(start, from), to - b)
  return [{ from, to: start }, { from: start + b, to }].filter((i) => i.to > i.from)
}

function overlaps(intervals: Interval[], slot: Interval): boolean {
  return intervals.some((i) => i.from < slot.to && i.to > slot.from)
}

function covers(intervals: Interval[], slot: Interval): boolean {
  // Merge, then look for one piece spanning the slot.
  const sorted = [...intervals].sort((a, b) => a.from - b.from)
  let curFrom = -1
  let curTo = -1
  for (const i of sorted) {
    if (i.from <= curTo) curTo = Math.max(curTo, i.to)
    else { curFrom = i.from; curTo = i.to }
    if (curFrom <= slot.from && curTo >= slot.to) return true
  }
  return false
}

export function staffFactor(s: Pick<StaffPresence, "qualification" | "counts_toward_ratio">, rules: RatioRules): number {
  if (!s.counts_toward_ratio) return 0
  return rules.staff_factors[s.qualification ?? "assistant"] ?? 0
}

export function evaluateSlot(
  slot: Interval, children: ChildPresence[], staff: StaffPresence[], rules: RatioRules, bands: RatioBand[],
): RatioSlot {
  const here = children.filter((c) => overlaps(c.intervals, slot))
  const on = staff.filter((s) => covers(s.intervals, slot))
  let weighted = 0
  let required = 0
  for (const c of here) {
    const b = bandFor(c.age_months, bands)
    weighted += b.weight
    required += b.weight / b.children_per_staff
  }
  const counted = on.filter((s) => staffFactor(s, rules) > 0)
  const staffUnits = counted.reduce((sum, s) => sum + staffFactor(s, rules), 0)
  const qualified = counted.filter((s) => s.qualification === "qualified").length

  let status: RatioStatus
  let reason: string | null = null
  if (here.length === 0) {
    status = "empty"
  } else if (staffUnits + EPS < required) {
    status = "breach"
    reason = `Needs ${round2(required)} staff, ${round2(staffUnits)} on the floor`
  } else if (rules.require_qualified && qualified === 0) {
    status = "breach"
    reason = "No qualified staff member on the floor"
  } else if (required + EPS >= rules.tight_threshold * staffUnits) {
    status = "tight"
    reason = `${round2(required)} of ${round2(staffUnits)} staff needed`
  } else {
    status = "ok"
  }
  return {
    ...slot, children: here.length, weighted: round2(weighted), required: round2(required), staff: round2(staffUnits),
    qualified, status, reason, kid_ids: here.map((c) => c.kid_id), user_ids: counted.map((s) => s.user_id),
  }
}

/** Every slot of one class day. */
export function computeDay(args: {
  opens: number; closes: number; children: ChildPresence[]; staff: StaffPresence[]; rules: RatioRules; bands: RatioBand[]
}): RatioSlot[] {
  return slotsFor(args.opens, args.closes).map((s) => evaluateSlot(s, args.children, args.staff, args.rules, args.bands))
}

export function worstStatus(statuses: RatioStatus[]): RatioStatus {
  return statuses.reduce<RatioStatus>((w, s) => (STATUS_ORDER[s] > STATUS_ORDER[w] ? s : w), "empty")
}

export function summarise(slots: RatioSlot[]): DaySummary {
  const len = (s: RatioSlot) => s.to - s.from
  let worst: RatioSlot | null = null
  for (const s of slots) {
    if (s.status === "empty") continue
    if (!worst || STATUS_ORDER[s.status] > STATUS_ORDER[worst.status]
      || (s.status === worst.status && s.required - s.staff > worst.required - worst.staff)) worst = s
  }
  return {
    status: worstStatus(slots.map((s) => s.status)),
    open_minutes: slots.reduce((n, s) => n + len(s), 0),
    ok_minutes: slots.filter((s) => s.status === "ok" || s.status === "empty").reduce((n, s) => n + len(s), 0),
    tight_minutes: slots.filter((s) => s.status === "tight").reduce((n, s) => n + len(s), 0),
    breach_minutes: slots.filter((s) => s.status === "breach").reduce((n, s) => n + len(s), 0),
    worst,
  }
}

/** Completed months of age on a date (YYYY-MM-DD). */
export function ageInMonthsOn(dateOfBirth: string | null | undefined, date: string): number | null {
  if (!dateOfBirth) return null
  const [by, bm, bd] = dateOfBirth.slice(0, 10).split("-").map(Number)
  const [y, m, d] = date.split("-").map(Number)
  if (![by, bm, bd, y, m, d].every(Number.isFinite)) return null
  const months = (y - by) * 12 + (m - bm) - (d < bd ? 1 : 0)
  return months < 0 ? null : months
}

export const DEFAULT_RATIO_RULES: RatioRules = {
  bands: [
    { label: "Babies (under 18 months)", min_months: 0, max_months: 17, children_per_staff: 5, weight: 1.5 },
    { label: "18 months to kindergarten", min_months: 18, max_months: 47, children_per_staff: 5, weight: 1 },
    { label: "Kindergarten and school age", min_months: 48, max_months: null, children_per_staff: 5, weight: 0.5 },
  ],
  location_overrides: [],
  tight_threshold: 0.9,
  half_day: { am_until: "13:00", pm_from: "12:00" },
  staff_factors: { qualified: 1, in_training: 1, assistant: 1, intern: 0.5, other: 1 },
  require_qualified: true,
  default_hours: { opens: "07:00", closes: "18:30" },
}
