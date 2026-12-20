import { decisionsSchema, languageSchema } from "../kid_consents/kid_consents.validation"
import { z } from "zod"
import { bookingDaysSchema } from "../kid_bookings/kid_bookings.validation"

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date (YYYY-MM-DD)")
const feeMinor = z.number().int("Fee in Rappen (whole number)").min(0).max(100_000_000).nullish().transform((v) => v ?? null)

export const createContractSchema = z.object({
  family_id:   z.string().uuid("Invalid family"),
  kid_id:      z.string().uuid("Invalid kid"),
  template_id: z.string().uuid("Invalid template"),
  valid_from:  isoDate,
  valid_until: isoDate,
  booking_id:  z.string().uuid().nullish().transform((v) => v ?? null),
  monthly_fee_minor: feeMinor,
  currency_id: z.string().uuid().nullish().transform((v) => v ?? null),
})

// Signing states are reached by the signing flow; by hand a contract can only be voided.
// The old values are still accepted from older clients.
export const updateContractSchema = z.object({
  status: z.enum(["void", "Cancelled"]).transform(() => "void" as const).optional(),
})

/** Contract for an enquiry: books the days (a planned booking) and renders the template. */
export const enrollmentContractSchema = z.object({
  template_id: z.string().uuid("Pick a template"),
  class_id: z.string().uuid("Pick a class"),
  valid_from: z.string().date("Use a valid start date"),
  valid_until: z.string().date("Use a valid end date").nullish().transform((v) => v ?? null),
  days: bookingDaysSchema,
  monthly_fee_minor: feeMinor,
  currency_id: z.string().uuid().nullish().transform((v) => v ?? null),
  override_age_range: z.boolean().optional().default(false),
  override_reason: z.string().trim().max(500).optional(),
}).refine((v) => !v.valid_until || v.valid_until >= v.valid_from, { path: ["valid_until"], message: "The end date is before the start date" })

/** A guardian signing on /p/<token>: typed full name + explicit agreement. */
export const signContractSchema = z.object({
  token: z.string().min(20).max(200),
  signed_name: z.string().trim().min(2, "Type your full name").max(120, "Too long")
    .refine(s => !/756(?:[.\s-]*\d){10}/.test(s), "Do not enter AHV/AVS numbers."),
  decisions: decisionsSchema.optional(),
  language: languageSchema.default("en"),
  agree: z.literal(true, { message: "Please confirm that you agree" }),
})

export type CreateContractInput = z.infer<typeof createContractSchema>
export type UpdateContractInput = z.infer<typeof updateContractSchema>
export type EnrollmentContractInput = z.infer<typeof enrollmentContractSchema>
