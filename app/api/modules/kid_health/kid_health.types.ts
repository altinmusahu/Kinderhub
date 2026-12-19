import type { AllergenCategory, HealthAccessAction, HealthAccessContext, MedicalNoteType, Severity } from "@/lib/kid-health"

// Sensitive (nFADP). Only read through KidHealthService, which writes kid_health_access_log.

export type KidAllergy = {
  id: string
  tenant_id: string
  kid_id: string
  allergen: string
  allergen_category: AllergenCategory
  severity: Severity
  reaction: string | null
  action_plan: string | null
  has_epipen: boolean
  verified_by_doctor: boolean
  created_at: string
  updated_at: string
}

export type KidMedicalNote = {
  id: string
  tenant_id: string
  kid_id: string
  type: MedicalNoteType
  title: string
  notes: string | null
  created_at: string
  updated_at: string
}

export type KidMedicationPlan = {
  id: string
  tenant_id: string
  kid_id: string
  name: string
  dose: string
  route: string | null
  schedule_text: string | null
  as_needed: boolean
  reason: string | null
  start_date: string
  end_date: string | null
  authorised_by_parent_id: string | null
  authorisation_doc_id: string | null
  created_at: string
  updated_at: string
}

export type KidMedicationLog = {
  id: string
  tenant_id: string
  plan_id: string
  kid_id: string
  given_at: string
  dose_given: string
  given_by_user_id: string
  witnessed_by_user_id: string | null
  notes: string | null
  created_at: string
  given_by_name?: string | null
  witnessed_by_name?: string | null
}

export type KidHealthAccessLogEntry = {
  id: string
  kid_id: string
  user_id: string
  user_name: string | null
  action: HealthAccessAction
  context: HealthAccessContext | null
  created_at: string
}

export type KidHealthRecord = {
  allergies: KidAllergy[]
  medical_notes: KidMedicalNote[]
  medication_plans: (KidMedicationPlan & { logs: KidMedicationLog[] })[]
}

/** One child's allergies for a class-level view (roster card, allergy sheet). */
export type ClassAllergyEntry = {
  kid_id: string
  firstname: string
  lastname: string
  allergies: KidAllergy[]
  medical_notes: KidMedicalNote[]
}

/** Row of the Owner-only health export. */
export type HealthExportRow = {
  child: string
  date_of_birth: string | null
  class: string | null
  record: "allergy" | "medical_note" | "medication_plan"
  title: string
  category: string
  severity: string
  details: string
}

export type HealthEntity = "allergies" | "notes" | "medications" | "medication-logs"
