import { z } from "zod"
import { externalReferenceSchema, externalReferenceUpdateSchema } from "@/lib/identifiers"
import { preferredLanguageSchema } from "@/lib/locale-settings"

export const createParentsSchema = z.object({
  family_id:       z.string().min(1, "Family is required"),
  firstname:       z.string().min(1, "Firstname is required"),
  lastname:        z.string().min(1, "Lastname is required"),
  date_of_birth:   z.string().date(),
  personal_number: externalReferenceSchema, // "External reference" — never an AHV number
  is_active:       z.boolean().default(true),
  phone_number:    z.string().min(1, "Phone number is required"),
  address:         z.string().default(""),
  pick_up:         z.boolean().default(false),
  tenant_id:       z.string().min(1, "Tenant is required"),
  email:                          z.string().email().nullable().optional().default(null),
  work_phone_number:              z.string().nullable().optional().default(null),
  has_legal_custody:              z.boolean().nullable().optional().default(null),
  custody_notes:                  z.string().nullable().optional().default(null),
})

export const updateParentsSchema = createParentsSchema.partial()

// The routes take loosely-typed bodies; this checks the identifier field on both create and
// update. Absent → undefined (leave unchanged on update).
export const parentIdentifiersSchema = z.object({
  // An absent field must stay absent, not become null (which would clear it).
  personal_number: externalReferenceUpdateSchema,
})

/** preferred_language on create / update: a language, null (= organisation default) or absent (unchanged). */
export const parentLanguageSchema = z.object({
  preferred_language: preferredLanguageSchema.optional(),
})

export type CreateParentInput = z.infer<typeof createParentsSchema>
export type UpdateParentInput = z.infer<typeof updateParentsSchema>
