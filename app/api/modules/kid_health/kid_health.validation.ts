import { z } from "zod"
import { ALLERGEN_CATEGORIES, EDITABLE_NOTE_TYPES, MEDICAL_NOTE_TYPES, SEVERITIES } from "@/lib/kid-health"

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-19")
const required = (label: string, max = 200) => z.string().trim().min(1, `${label} is required`).max(max, `${label} is too long`)
const optionalText = (max = 2000) => z.string().trim().max(max, "Too long").nullish().transform((v) => v || null)

// Update schemas are built from field sets WITHOUT .default(): in Zod 4 a defaulted field inside
// .partial() is still filled in, so a PATCH of one field would silently reset e.g. has_epipen.
const allergyFields = z.object({
  allergen: required("Allergen", 120),
  allergen_category: z.enum(ALLERGEN_CATEGORIES, { message: "Pick an allergen category" }),
  severity: z.enum(SEVERITIES, { message: "Pick a severity" }),
  reaction: optionalText(1000),
  action_plan: optionalText(2000),
  has_epipen: z.boolean(),
  verified_by_doctor: z.boolean(),
})
export const createAllergySchema = allergyFields.extend({
  has_epipen: z.boolean().default(false),
  verified_by_doctor: z.boolean().default(false),
})
export const updateAllergySchema = allergyFields.partial()

/** Every stored type, including notes imported from the old free-text columns. */
export const medicalNoteTypeSchema = z.enum(MEDICAL_NOTE_TYPES)

// Staff create and edit only the regular types. Editing an imported note means picking one of
// these, which takes it off the "Needs review" list.
export const createMedicalNoteSchema = z.object({
  type: z.enum(EDITABLE_NOTE_TYPES, { message: "Pick a type" }),
  title: required("Title", 160),
  notes: optionalText(4000),
})
export const updateMedicalNoteSchema = createMedicalNoteSchema.partial()

const medicationPlanFields = z.object({
  name: required("Medication", 160),
  dose: required("Dose", 120),
  route: optionalText(60),
  schedule_text: optionalText(500),
  as_needed: z.boolean(),
  reason: optionalText(500),
  start_date: isoDate,
  end_date: isoDate.or(z.literal("")).nullish().transform((v) => v || null),
  authorised_by_parent_id: z.string().uuid().nullish().transform((v) => v || null),
  authorisation_doc_id: z.string().uuid().nullish().transform((v) => v || null),
})
const endNotBeforeStart = (v: { start_date?: string; end_date?: string | null }) =>
  !v.start_date || !v.end_date || v.end_date >= v.start_date
const endMessage = { message: "End date can't be before the start date", path: ["end_date"] }

export const createMedicationPlanSchema = medicationPlanFields
  .extend({ as_needed: z.boolean().default(false) })
  .refine(endNotBeforeStart, endMessage)
export const updateMedicationPlanSchema = medicationPlanFields.partial().refine(endNotBeforeStart, endMessage)

export const createMedicationLogSchema = z.object({
  plan_id: z.string().uuid("Pick a medication plan"),
  given_at: z.string().datetime({ offset: true, message: "Invalid time" }).optional(),
  dose_given: required("Dose given", 120),
  witnessed_by_user_id: z.string().uuid().nullish().transform((v) => v || null),
  notes: optionalText(1000),
})
// The plan, the child and the person who gave it never change after the fact.
export const updateMedicationLogSchema = z.object({
  witnessed_by_user_id: z.string().uuid().nullish().transform((v) => v || null),
  notes: optionalText(1000),
}).partial()
