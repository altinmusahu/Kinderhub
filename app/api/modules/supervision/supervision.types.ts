import type { Weekday } from "@/lib/bookings"
import type { CheckStatus, StaffCheckType } from "@/lib/staff-compliance"
import type { Qualification } from "@/lib/ratio-engine"
import type { IncidentSeverity, IncidentType } from "../incidents/incidents.types"
import type { ReportSummaryRow } from "../ratio/ratio.types"

/** Licensed places vs places booked on one weekday (peak over the period, morning/afternoon). */
export type SupervisionWeekday = {
  weekday: Weekday
  licensed: number | null
  /** Most children booked at once on this weekday in the period (max of morning and afternoon). */
  booked: number
  am: number
  pm: number
  /** licensed - booked (null when no licence is entered). Negative = over the licence. */
  free: number | null
}

/**
 * One staff member. Compliance is status only: never the extract's result, notes, files or dates
 * of a criminal-record check (D6). Null when the viewer has no staff_checks view.
 */
export type SupervisionStaff = {
  user_id: string
  name: string
  position: string | null
  qualification: Qualification | null
  pensum: number | null
  compliance: { status: CheckStatus; checks: { type: StaffCheckType; status: CheckStatus }[] } | null
}

export type SupervisionIncidents = {
  total: number
  by_type: { type: IncidentType; count: number }[]
  by_severity: Record<IncidentSeverity, number>
}

export type SupervisionReport = {
  location: { id: string; name: string; licensed_places: number | null }
  from: string
  /** Bookings and staff cover [from, until]; the ratio part is capped at today (`ratio_to`). */
  until: string
  ratio_to: string
  generated_at: string
  capacity: { licensed_places: number | null; classes_capacity: number; over: number }
  classes: { id: string; name: string; capacity: number }[]
  weekdays: SupervisionWeekday[]
  staff: SupervisionStaff[]
  compliance_included: boolean
  ratio: ReportSummaryRow[]
  /** Null when the viewer has no incidents view. */
  incidents: SupervisionIncidents | null
}

export class SupervisionNotFoundError extends Error {}
export class SupervisionInvalidError extends Error {}
