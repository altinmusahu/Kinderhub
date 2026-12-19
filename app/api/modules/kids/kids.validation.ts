import { DIET_PREFERENCES } from "@/lib/diet"
import { z } from "zod"
import { ageInMonthsAt, toIsoDate } from "@/lib/age-range"
import { externalReferenceSchema } from "@/lib/identifiers"

const ADULT_AGE_MONTHS = 18 * 12

// DOB must be a real date in the past, and the child must be under 18 on the day they are added.
export const kidDateOfBirthSchema = z
  .string()
  .date("Date of birth must be a valid date (YYYY-MM-DD)")
  .refine((dob) => dob < toIsoDate(new Date()), { message: "Date of birth must be in the past" })
  .refine((dob) => (ageInMonthsAt(dob, new Date()) ?? 0) < ADULT_AGE_MONTHS, {
    message: "A child must be under 18 years old",
  })

/**
 * Non-blocking checks shown to the user: a valid DOB that is unusual for a Kita, most often a
 * typo in the year.
 */
export function kidDateOfBirthWarnings(dob: string, today: Date = new Date()): string[] {
  const months = ageInMonthsAt(dob, today)
  if (months === null || months < 0) return []
  if (months < 3) return ["This child is under 3 months old — please double-check the date of birth."]
  // Over 7 = born before the same calendar day 7 years ago (turning 7 today is not "over").
  const todayIso = toIsoDate(today)
  const sevenYearsAgo = `${Number(todayIso.slice(0, 4)) - 7}${todayIso.slice(4)}`
  if (dob.slice(0, 10) < sevenYearsAgo) {
    return ["This child is over 7 years old — please double-check the date of birth."]
  }
  return []
}

// Body of POST /api/kids. Class assignment is not accepted here: enrollment goes through
// PUT /api/kids/:classId/kids/:kidId, which checks capacity and the class age range.
export const createKidBodySchema = z.object({
  family_id:       z.string().uuid("Family is required"),
  firstname:       z.string().trim().min(1, "First name is required"),
  lastname:        z.string().trim().min(1, "Last name is required"),
  date_of_birth:   kidDateOfBirthSchema,
  personal_number: externalReferenceSchema,
  gender:          z.string().trim().min(1).optional().default("Other"),
  // Health data is never accepted here: it's recorded on the child's Health tab
  // (kid_allergies / kid_medical_notes, "kid_health" permission). Unknown keys are dropped.
})

export const kidDietSchema = z.object({
  preferences: z.array(z.enum(DIET_PREFERENCES)).max(DIET_PREFERENCES.length).transform((v) => [...new Set(v)]),
  notes: z.string().trim().max(500, "Too long").nullish().transform((v) => v || null),
})
export type KidDietInput = z.infer<typeof kidDietSchema>

export const createKidsSchema = createKidBodySchema.extend({
  class_id:  z.string().nullable().optional(),
  tenant_id: z.string().min(1, "Tenant is required"),
})

export const updateKidsSchema = createKidsSchema.partial()

export type CreateKidBodyInput = z.infer<typeof createKidBodySchema>
export type CreateKidsInput = z.infer<typeof createKidsSchema>
export type UpdateKidsInput = z.infer<typeof updateKidsSchema>
