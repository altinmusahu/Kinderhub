/** documents.category (text, validated with Zod). Null = uncategorised. */
export const DOCUMENT_CATEGORIES = ["custody", "id", "medical", "contract", "consent", "other"] as const
export type DocumentCategory = typeof DOCUMENT_CATEGORIES[number]

/**
 * documents.entity_type: records that hold MANY attachments (documents.entity_type + entity_id).
 * A record with a single file keeps a *_document_id FK on its own table instead (like
 * kid_medication_plans.authorisation_doc_id). Don't add more per-module FK columns to documents.
 * Feature tasks add their types here (e.g. compliance, subsidies).
 */
export const DOCUMENT_ENTITY_TYPES = ["incident", "staff_compliance", "invoice", "kid_subsidy", "payslip"] as const
export type DocumentEntityType = typeof DOCUMENT_ENTITY_TYPES[number]

export type Documents = {
  id: string
  file_url: string
  kid_id: string | null
  user_id: string | null
  family_id: string | null
  parent_id: string | null
  class_id: string | null
  category: DocumentCategory | null
  created_at: string
  /** Set together or both null (DB check documents_entity_ref_pair). */
  entity_type?: DocumentEntityType | null
  entity_id?: string | null
}

export type CreateDocumentsDto = Omit<Documents, "id" | "created_at" | "category"> & { tenant_id: string; category?: DocumentCategory | null }
export type UpdateDocumentsDto = Partial<Omit<Documents, "id" | "created_at">>

export type DocumentWithSubject = {
  id: string
  file_url: string
  storage_path: string
  kid_id: string | null
  user_id: string | null
  family_id: string | null
  parent_id: string | null
  class_id: string | null
  subject_name: string | null
  subject_type: "Family" | "Staff" | "Child" | "Parent" | null
  category: DocumentCategory | null
  created_at: string
}

export type UploadDocumentInput = {
  tenant_id: string
  file: File
  kid_id: string | null
  user_id: string | null
  family_id: string | null
  parent_id: string | null
  class_id: string | null
  category: DocumentCategory | null
}
