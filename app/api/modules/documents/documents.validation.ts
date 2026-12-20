import { z } from "zod"
import { DOCUMENT_CATEGORIES, DOCUMENT_ENTITY_TYPES } from "./documents.types"

/** The record a document is attached to (many-attachments link). Both fields, or neither. */
export const documentEntityRefSchema = z.object({
  entity_type: z.enum(DOCUMENT_ENTITY_TYPES, { message: "Unknown record type" }),
  entity_id: z.string().uuid(),
})

/** Optional on upload; "" or absent = uncategorised. */
export const documentCategorySchema = z
  .enum(DOCUMENT_CATEGORIES, { message: "Unknown document category" })
  .or(z.literal(""))
  .nullish()
  .transform((v) => (v ? v : null))

export const createDocumentSchema = z.object({
  file_url: z.string().min(1, "File is required"),
  kid_id: z.string().nullable().optional().default(null),
  user_id: z.string().nullable().optional().default(null),
  family_id: z.string().nullable().optional().default(null),
  parent_id: z.string().nullable().optional().default(null),
})

export const updateDocumentSchema = createDocumentSchema.partial()

export type CreateDocumentInput = z.infer<typeof createDocumentSchema>
export type UpdateDocumentInput = z.infer<typeof updateDocumentSchema>