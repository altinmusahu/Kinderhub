import { z } from "zod"

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-19")
const required = (label: string, max = 120) => z.string().trim().min(1, `${label} is required`).max(max, `${label} is too long`)
const optionalText = (max = 1000) => z.string().trim().max(max, "Too long").nullish().transform((v) => v || null)
const phone = z.string().trim().regex(/^\+?[0-9 ()./-]{6,30}$/, "Enter a valid phone number")
const optionalId = z.string().uuid().nullish().transform((v) => v || null)

// Update schemas never carry .default(): in Zod 4 defaults inside .partial() are still applied.
const contactFields = z.object({
  name: required("Name"),
  relation: optionalText(60),
  phone,
  priority: z.number().int().min(1, "Priority starts at 1").max(9),
  notes: optionalText(500),
})
export const createEmergencyContactSchema = contactFields.extend({ priority: contactFields.shape.priority.default(1) })
export const updateEmergencyContactSchema = contactFields.partial()

const pickupFields = z.object({
  name: required("Name"),
  relation: optionalText(60),
  phone: phone.nullish().or(z.literal("")).transform((v) => v || null),
  id_check_note: optionalText(300),
  valid_from: isoDate,
  valid_until: isoDate.nullish().or(z.literal("")).transform((v) => v || null),
  created_by_parent_id: optionalId,
})
const untilNotBeforeFrom = (v: { valid_from?: string; valid_until?: string | null }) =>
  !v.valid_from || !v.valid_until || v.valid_until >= v.valid_from
const untilMessage = { message: "“Valid until” can't be before “valid from”", path: ["valid_until"] }
export const createAuthorisedPickupSchema = pickupFields.refine(untilNotBeforeFrom, untilMessage)
export const updateAuthorisedPickupSchema = pickupFields.partial().refine(untilNotBeforeFrom, untilMessage)

const restrictionFields = z.object({
  person_name: required("Name of the person"),
  parent_id: optionalId,
  note: optionalText(1000),
  document_id: optionalId,
})
export const createPickupRestrictionSchema = restrictionFields
export const updatePickupRestrictionSchema = restrictionFields.partial()

/** At check-out: who collected the child. */
export const pickedUpBySchema = z.object({
  type: z.enum(["guardian", "authorised_pickup"]),
  id: z.string().uuid("Select who picked the child up"),
})

export const PICKUP_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const
export const PICKUP_PHOTO_MAX_BYTES = 5 * 1024 * 1024
