import { z } from "zod"

// Inclusive bounds in completed months (see lib/age-range.ts). 216 months = 18 years.
const ageMonths = z.number().int("Age must be a whole number of months").min(0, "Age can't be negative").max(216, "Age must be under 18 years")

const classFields = z.object({
  name:               z.string().min(1, "Name is required"),
  min_age_months:     ageMonths,
  max_age_months:     ageMonths,
  location_id:        z.string().uuid("Invalid location"),
  starts_at:          z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Start date must be YYYY-MM-DD"),
  ends_at:            z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "End date must be YYYY-MM-DD"),
  capacity:           z.number().int().positive("Capacity must be a positive number"),
  lead_user_id:       z.string().uuid("Invalid lead user"),
  assistant_user_id:  z.string().uuid("Invalid assistant user").nullable().optional(),
  schedule:           z.record(z.string(), z.unknown()).nullable().optional(),
})

function checkAgeRange(
  value: { min_age_months?: number; max_age_months?: number },
  ctx: z.RefinementCtx,
) {
  const hasMin = value.min_age_months !== undefined
  const hasMax = value.max_age_months !== undefined
  if (hasMin !== hasMax) {
    ctx.addIssue({ code: "custom", path: [hasMin ? "max_age_months" : "min_age_months"], message: "Set both the minimum and maximum age" })
    return
  }
  if (hasMin && hasMax && value.min_age_months! > value.max_age_months!) {
    ctx.addIssue({ code: "custom", path: ["max_age_months"], message: "Maximum age must be at least the minimum age" })
  }
}

export const createClassSchema = classFields.superRefine(checkAgeRange)

export const updateClassSchema = classFields.partial().superRefine(checkAgeRange)

export type CreateClassInput = z.infer<typeof createClassSchema>
export type UpdateClassInput = z.infer<typeof updateClassSchema>
