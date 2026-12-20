import type { RatioDay } from "@/lib/ratio-day"
import type { RatioStatus } from "@/lib/ratio-engine"

export type ClassRatioView = RatioDay & {
  class_id: string
  class_name: string
  /** The slot containing `now` (live mode, today). */
  current: RatioDay["slots"][number] | null
  staff: { user_id: string; name: string; qualification: string | null; counts_toward_ratio: boolean; start: string; end: string }[]
}

export type WeekHeat = {
  monday: string
  days: {
    date: string
    location: { slots: { from: number; status: RatioStatus; reason: string | null }[]; status: RatioStatus } | null
    classes: { class_id: string; name: string; status: RatioStatus; slots: { from: number; status: RatioStatus; reason: string | null }[] }[]
  }[]
}

export type ReportRow = {
  date: string
  class_id: string
  class_name: string
  location_name: string
  source: "check-ins" | "bookings"
  open_minutes: number
  ok_minutes: number
  tight_minutes: number
  breach_minutes: number
  status: RatioStatus
  worst_time: string | null
  worst_children: number | null
  worst_required: number | null
  worst_staff: number | null
  worst_reason: string | null
}

export type ReportSummaryRow = {
  class_id: string
  class_name: string
  location_name: string
  days_open: number
  days_with_breach: number
  open_minutes: number
  tight_minutes: number
  breach_minutes: number
  compliant_percent: number
}
