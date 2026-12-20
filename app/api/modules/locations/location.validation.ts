import { z } from "zod"

/** Places in the operating licence: a whole number 1–1000, or null (not entered). "" counts as null. */
export const licensedPlaces = z.preprocess(
  (v) => (v === "" ? null : v),
  z.coerce.number().int("Licensed places must be a whole number").min(1, "Licensed places must be at least 1").max(1000, "Licensed places must be at most 1000").nullable(),
)

export const createLocationSchema = z.object({
  tenant_id: z.string().min(1, "tenant is required"),
  name: z.string().min(1, "Name is required"),
  street: z.string().min(1, "Street is required"),
  house_number: z.string().nullable().optional().default(null),
  postal_code: z.string().nullable().optional().default(null),
  city: z.string().min(1, "City is required"),
  country: z.string().min(1, "Country is required"),
  licensed_places: licensedPlaces.optional(),
})

// The tenant never changes, and .partial() must not re-apply defaults (it would clear fields on a partial edit).
export const updateLocationSchema = z.object({
  name: z.string().min(1, "Name is required"),
  street: z.string().min(1, "Street is required"),
  house_number: z.string().nullable(),
  postal_code: z.string().nullable(),
  city: z.string().min(1, "City is required"),
  country: z.string().min(1, "Country is required"),
  licensed_places: licensedPlaces,
}).partial()

export type CreateLocationInput = z.infer<typeof createLocationSchema>
export type UpdateLocationInput = z.infer<typeof updateLocationSchema>
