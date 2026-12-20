// Enrollment priority score: pure, no I/O. Weights come from tenant_settings
// 'enrollment.priority_weights'. The breakdown is what the enrollment page shows next to the
// score, so a Kita can explain every place it offers.

import { carePercentage, type BookingDays, type DayUnits, DEFAULT_DAY_UNITS } from "./bookings"

export type PriorityWeights = {
  sibling_enrolled: number
  employer_partner: number
  per_month_waiting: number
  max_waiting_months: number
  per_10_percent_care: number
}

export const DEFAULT_PRIORITY_WEIGHTS: PriorityWeights = {
  sibling_enrolled: 30, employer_partner: 20, per_month_waiting: 2, max_waiting_months: 24, per_10_percent_care: 1,
}

export type PriorityFactor = "sibling_enrolled" | "employer_partner" | "waiting_time" | "care_percentage"
export type PriorityPart = { factor: PriorityFactor; label: string; detail: string; points: number }
export type PriorityBreakdown = { total: number; parts: PriorityPart[] }

export type PriorityInput = {
  sibling_enrolled: boolean
  employer_partner: boolean
  /** When the child went on the list (waitlists.created_at), YYYY-MM-DD or ISO. */
  created_at: string
  desired_days: BookingDays | null
}

/** Completed months between two dates (YYYY-MM-DD), never negative. */
export function completedMonths(from: string, to: string): number {
  const [fy, fm, fd] = from.slice(0, 10).split("-").map(Number)
  const [ty, tm, td] = to.slice(0, 10).split("-").map(Number)
  if (![fy, fm, fd, ty, tm, td].every(Number.isFinite)) return 0
  const months = (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0)
  return Math.max(0, months)
}

export function computePriority(
  entry: PriorityInput,
  weights: PriorityWeights = DEFAULT_PRIORITY_WEIGHTS,
  today: string = new Date().toISOString().slice(0, 10),
  units: DayUnits = DEFAULT_DAY_UNITS,
): PriorityBreakdown {
  const parts: PriorityPart[] = []

  parts.push({
    factor: "sibling_enrolled", label: "Sibling enrolled",
    detail: entry.sibling_enrolled ? "Yes" : "No",
    points: entry.sibling_enrolled ? weights.sibling_enrolled : 0,
  })
  parts.push({
    factor: "employer_partner", label: "Partner employer",
    detail: entry.employer_partner ? "Yes" : "No",
    points: entry.employer_partner ? weights.employer_partner : 0,
  })

  const months = completedMonths(entry.created_at, today)
  const counted = Math.min(months, weights.max_waiting_months)
  parts.push({
    factor: "waiting_time", label: "Time on the list",
    detail: months > counted ? `${months} months (max ${counted} counted)` : `${months} month${months === 1 ? "" : "s"}`,
    points: counted * weights.per_month_waiting,
  })

  const pct = entry.desired_days ? carePercentage(entry.desired_days, units) : 0
  parts.push({
    factor: "care_percentage", label: "Care requested",
    detail: `${pct}%`,
    points: Math.floor(pct / 10) * weights.per_10_percent_care,
  })

  return { total: parts.reduce((s, p) => s + p.points, 0), parts }
}
