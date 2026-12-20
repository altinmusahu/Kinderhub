import type { AgeFit } from "@/lib/age-range"

export type EnrollmentClass = {
  id: string
  name: string
  capacity: number
  min_age_months: number | null
  max_age_months: number | null
  starts_at: string | null
}

export type EnrollmentKid = {
  id: string
  firstname: string
  lastname: string
  date_of_birth: string | null
  class_id: string | null
  family_id: string | null
}

export type EnrollmentBlockCode =
  | "CLASS_FULL"            // no spot left — offer the waitlist instead
  | "AGE_OUT_OF_RANGE"      // outside min/max — needs an explicit override + reason
  | "OVERRIDE_NOT_ALLOWED"  // override requested by someone without classes:edit

export type EnrollmentBlockDetails = {
  class_id: string
  kid_id: string
  capacity: number
  enrolled: number
  kid_age_months: number | null
  min_age_months: number | null
  max_age_months: number | null
  reference_date: string
  age_fit: AgeFit
  /** Weekdays with no place left (per-weekday capacity check). */
  full_weekdays?: string[]
}

export type EnrollmentDecision =
  | { ok: true; already_enrolled: boolean; override: null | { reason: string }; details: EnrollmentBlockDetails }
  | { ok: false; code: EnrollmentBlockCode; message: string; details: EnrollmentBlockDetails }

export type ClassEnrollmentOverride = {
  id: string
  tenant_id: string
  class_id: string
  kid_id: string
  override_type: "age_range"
  reason: string
  kid_age_months: number | null
  min_age_months: number | null
  max_age_months: number | null
  reference_date: string
  created_by: string
  created_at: string
}

// Return value of the enroll_kid_in_class() database function. No longer called (enrollment
// goes through save_kid_booking()); kept until the function is dropped.
export type EnrollmentResultCode = "ENROLLED" | "ALREADY_ENROLLED" | "CLASS_FULL" | "CLASS_NOT_FOUND" | "KID_NOT_FOUND"
