import { z } from "zod"
import { DOCUMENT_CATEGORIES } from "./documents.types"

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