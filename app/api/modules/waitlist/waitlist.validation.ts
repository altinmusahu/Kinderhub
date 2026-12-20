import { z } from "zod"
import { kidDateOfBirthSchema } from "../kids/kids.validation"
import { bookingDaysSchema } from "../kid_bookings/kid_bookings.validation"
import { ENQUIRY_SOURCES, WAITLIST_STAGES } from "./waitlist.types"

const uuid = z.string().uuid()
const optionalText = (max: number) => z.string().trim().max(max, "Too long").nullish().transform((v) => v || null)
const isoDate = z.string().date("Use a valid date (YYYY-MM-DD)")

function inOneYear(): string {
  const d = new Date()
  d.setFullYear(d.getFullYear() + 1)
  return d.toISOString().slice(0, 10)
}
const expectedBirthSchema = isoDate.refine(
  (d) => d >= new Date().toISOString().slice(0, 10) && d <= inOneYear(),
  "Date of birth must be in the past, or an expected date within a year",
)

export const stageSchema = z.enum(WAITLIST_STAGES, { message: "Unknown stage" })

const pipelineFields = {
  class_id: uuid.nullish().transform((v) => v ?? null),
  desired_start_date: isoDate.nullish().transform((v) => v ?? null),
  desired_days: bookingDaysSchema.nullish().transform((v) => v ?? null),
  location_id: uuid.nullish().transform((v) => v ?? null),
  source: z.enum(ENQUIRY_SOURCES, { message: "Unknown source" }).nullish().transform((v) => v ?? null),
  employer_partner: z.boolean().optional().default(false),
  notes: optionalText(2000),
}

/**
 * A new enquiry: for a child already in Kinderhub (kid_id), or a new prospect family + child
 * (+ optional guardian). No AHV/AVS numbers are collected here (D7).
 */
export const createEnquirySchema = z
  .object({
    kid_id: uuid.optional(),
    prospect: z.object({
      family_name: z.string().trim().min(1, "Family name is required").max(120),
      kid_firstname: z.string().trim().min(1, "First name is required").max(80),
      kid_lastname: z.string().trim().min(1, "Last name is required").max(80),
      // Parents often enquire before the baby is born: a due date up to a year ahead is allowed.
      kid_date_of_birth: kidDateOfBirthSchema.or(expectedBirthSchema),
      guardian: z.object({
        firstname: z.string().trim().min(1, "Guardian first name is required").max(80),
        lastname: z.string().trim().min(1, "Guardian last name is required").max(80),
        email: z.string().trim().email("Invalid email").max(200).nullish().transform((v) => v || null),
        phone_number: optionalText(40),
      }).optional(),
    }).optional(),
    sibling_enrolled: z.boolean().optional(),
    stage: stageSchema.optional().default("enquiry"),
    ...pipelineFields,
  })
  .superRefine((v, ctx) => {
    if (!v.kid_id === !v.prospect) {
      ctx.addIssue({ code: "custom", path: ["kid_id"], message: "Pick a child or enter a new one" })
    }
  })
export type CreateEnquiryInput = z.infer<typeof createEnquirySchema>

export const updateEnquirySchema = z
  .object({
    stage: stageSchema,
    class_id: pipelineFields.class_id,
    desired_start_date: pipelineFields.desired_start_date,
    desired_days: pipelineFields.desired_days,
    location_id: pipelineFields.location_id,
    source: pipelineFields.source,
    sibling_enrolled: z.boolean(),
    employer_partner: z.boolean(),
    notes: pipelineFields.notes,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update")
export type UpdateEnquiryInput = z.infer<typeof updateEnquirySchema>

export const pipelineFilterSchema = z.object({
  class_id: uuid.optional(),
  stage: stageSchema.optional(),
  include_closed: z.union([z.boolean(), z.enum(["true", "false", "1", "0"])]).optional()
    .transform((v) => v === true || v === "true" || v === "1"),
})
