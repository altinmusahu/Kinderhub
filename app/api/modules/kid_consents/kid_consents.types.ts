import type { ConsentLanguage, Decision, Purpose } from "@/lib/consent"

export type KidConsent = Decision & {
  id: string
  kid_id: string
  given_by_parent_id: string
  method: "link" | "paper" | "contract"
  created_at: string
  document_id: string | null
  language: ConsentLanguage
}

export type ConsentProfile = {
  catalog: Purpose[]
  history: KidConsent[]
  guardians: { id: string; name: string }[]
  canEdit: boolean
  canUpload: boolean
  canViewDocuments: boolean
  canConfigure: boolean
}

export type ParentSubmission = {
  tenantId: string
  kidId: string
  token: string
  decisions: Decision[]
  language: ConsentLanguage
  signedName?: string
  context: { ip?: string | null; userAgent?: string | null }
}

export class ConsentConflict extends Error {
  constructor(message = "The wording changed. Reload and review the new version.") { super(message) }
}
