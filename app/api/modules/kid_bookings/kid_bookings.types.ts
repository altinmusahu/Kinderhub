import type { BookingDayValue, Weekday } from "@/lib/bookings"

export const BOOKING_STATUSES = ["planned", "active", "ended"] as const
export type BookingStatus = typeof BOOKING_STATUSES[number]
export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = { planned: "Planned", active: "Active", ended: "Ended" }

/** A kid_bookings row. days always has all seven weekdays. */
export type KidBooking = {
  id: string
  tenant_id: string
  kid_id: string
  class_id: string
  valid_from: string
  valid_until: string | null
  days: Record<Weekday, BookingDayValue>
  care_percentage: number
  status: BookingStatus
  migrated: boolean
  created_at: string
  updated_at: string
}

export type KidBookingView = KidBooking & { class_name: string | null }

/** Return value of the save_kid_booking() database function. */
export type SaveBookingResult =
  | { code: "SAVED"; booking_id: string }
  | { code: "CLASS_FULL"; weekday: Weekday; date: string }
  | { code: "OVERLAP" | "CLASS_NOT_FOUND" | "KID_NOT_FOUND" | "BOOKING_NOT_FOUND" }

export type BookingClass = {
  id: string
  name: string
  capacity: number
  min_age_months: number | null
  max_age_months: number | null
  starts_at: string | null
  schedule: Record<string, unknown> | null
}
