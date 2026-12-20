import type { Qualification } from "@/lib/ratio-engine"

export const SHIFT_STATUSES = ["planned", "confirmed", "cancelled"] as const
export type ShiftStatus = typeof SHIFT_STATUSES[number]
export const SHIFT_STATUS_LABELS: Record<ShiftStatus, string> = { planned: "Planned", confirmed: "Confirmed", cancelled: "Cancelled" }

export type StaffShift = {
  id: string
  tenant_id: string
  user_id: string
  location_id: string
  class_id: string | null
  starts_at: string
  ends_at: string
  break_minutes: number
  status: ShiftStatus
  notes: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

/** A shift as the roster shows it: local date and times (Europe/Zurich). */
export type ShiftView = StaffShift & {
  user_name: string
  class_name: string | null
  date: string
  start: string
  end: string
}

export type LeaveOverlap = {
  leave_id: string
  leave_type: string
  status: "approved" | "pending"
  start_date: string
  end_date: string
}

/** Staff member as the roster lists them, with the ratio fields of the work_tracking row valid today. */
export type RosterStaff = {
  id: string
  name: string
  is_active: boolean
  position_name: string | null
  qualification_level: Qualification | null
  counts_toward_ratio: boolean
  employment_percentage: number | null
}

export type ShiftSaveResult = { shift: ShiftView; warnings: string[] }
