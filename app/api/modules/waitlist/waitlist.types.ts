import type { BookingDayValue, Weekday } from "@/lib/bookings"
import type { PriorityBreakdown } from "@/lib/enrollment-priority"

/** The enrollment pipeline is the waitlists table. Order = board columns. */
export const WAITLIST_STAGES = [
  "enquiry", "tour_booked", "tour_done", "offered", "contract_sent", "signed", "declined", "withdrawn",
] as const
export type WaitlistStage = typeof WAITLIST_STAGES[number]

export const STAGE_LABELS: Record<WaitlistStage, string> = {
  enquiry: "Enquiry",
  tour_booked: "Tour booked",
  tour_done: "Tour done",
  offered: "Offered",
  contract_sent: "Contract sent",
  signed: "Signed",
  declined: "Declined",
  withdrawn: "Withdrawn",
}

/** Still waiting for a place (the class Waitlist tab shows these). */
export const OPEN_STAGES: readonly WaitlistStage[] = ["enquiry", "tour_booked", "tour_done", "offered", "contract_sent"]
/** The forecast's pipeline layer. */
export const PIPELINE_FORECAST_STAGES: readonly WaitlistStage[] = ["offered", "contract_sent"]

export const ENQUIRY_SOURCES = ["website", "phone", "email", "walk_in", "referral", "employer", "other"] as const
export type EnquirySource = typeof ENQUIRY_SOURCES[number]
export const SOURCE_LABELS: Record<EnquirySource, string> = {
  website: "Website", phone: "Phone", email: "Email", walk_in: "Walk-in", referral: "Referral", employer: "Employer", other: "Other",
}

export type WaitlistRow = {
  id: string
  tenant_id: string
  kid_id: string
  class_id: string | null
  created_at: string
  stage: WaitlistStage
  desired_start_date: string | null
  desired_days: Record<Weekday, BookingDayValue> | null
  location_id: string | null
  source: string | null
  sibling_enrolled: boolean
  employer_partner: boolean
  priority_score: number
  notes: string | null
  updated_at: string
}

export type WaitlistEntry = WaitlistRow & {
  // joined
  firstname?: string
  lastname?: string
  date_of_birth?: string | null
  family_id?: string | null
  family_name?: string | null
  kid_status?: string | null
  class_name?: string | null
  location_name?: string | null
}

/** A pipeline card / row: the entry plus its live score and breakdown. */
export type PipelineEntry = WaitlistEntry & {
  priority: PriorityBreakdown
  care_percentage: number
}

export type WaitlistInsert = Omit<WaitlistRow, "id" | "created_at" | "updated_at">

// A waitlist row whose kid has since been enrolled in a different class
// than the one they're still waitlisted for — surfaced as family activity.
export type ClassTransferEvent = {
  waitlist_id: string
  kid_id: string
  kid_name: string
  waitlisted_class_id: string
  waitlisted_class_name: string
  current_class_id: string
  current_class_name: string
  waitlisted_at: string
}
