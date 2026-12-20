import type { PlaceConfirmation } from "@/lib/billing/place-confirmation"
import type { SubsidyAmountType, SubsidyStatus } from "@/lib/billing/subsidy"

export type SubsidyProgram = {
  id: string
  tenant_id: string
  name: string
  municipality: string | null
  canton: string | null
  payer_name: string | null
  payer_address: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

export type KidSubsidy = {
  id: string
  tenant_id: string
  kid_id: string
  program_id: string
  booking_id: string | null
  valid_from: string
  valid_until: string | null
  amount_type: SubsidyAmountType
  amount_minor: number | null
  currency_id: string | null
  percent: number | null
  reference_number: string | null
  confirmed_care_percentage: number | null
  status: SubsidyStatus
  created_at: string
  updated_at: string
}

export type SubsidyFile = { id: string; name: string; url: string | null; created_at: string }

export type KidSubsidyView = KidSubsidy & {
  program_name: string
  kid_name: string
  currency: string | null
  /** Booked care % differs from the confirmed % (bookings overlapping the decision). */
  warnings: string[]
  files: SubsidyFile[]
}

export type KidSubsidiesOverview = {
  kid_id: string
  kid_name: string
  subsidies: KidSubsidyView[]
  confirmations: PlaceConfirmation[]
  programs: { id: string; name: string }[]
  bookings: { id: string; label: string; care_percentage: number }[]
}
