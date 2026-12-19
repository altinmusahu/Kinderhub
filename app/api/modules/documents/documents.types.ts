/** documents.category (text, validated with Zod). Null = uncategorised. */
export const DOCUMENT_CATEGORIES = ["custody", "id", "medical", "contract", "other"] as const
export type DocumentCategory = typeof DOCUMENT_CATEGORIES[number]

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
