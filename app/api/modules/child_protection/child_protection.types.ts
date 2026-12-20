import type { SensitiveAccessEntry } from "../sensitive_access/sensitive_access.types"
import type { ConcernCategory, ConcernStatus, Decision, EntryType, FlowStep, KesbContact } from "@/lib/child-protection"

/** A concerns row. Restricted: only the Owner and the child-protection leads ever receive one. */
export type Concern = {
  id: string
  tenant_id: string
  kid_id: string
  observed_at: string
  observed_by: string
  category: ConcernCategory
  description: string
  child_statements: string | null
  actions_taken: string | null
  status: ConcernStatus
  kesb_reported_at: string | null
  kesb_reference: string | null
  closed_reason: string | null
  created_at: string
  updated_at: string
}

/** An attachment as stored in concern_entries.attachments (path = key in the child-protection bucket). */
export type StoredAttachment = { path: string; name: string; mime: string; size: number }

export type ConcernEntryRow = {
  id: string
  tenant_id: string
  concern_id: string
  entry_type: EntryType
  occurred_at: string
  author_id: string
  body: string
  participants: string | null
  decision: Decision | null
  from_status: ConcernStatus | null
  to_status: ConcernStatus | null
  attachments: StoredAttachment[]
  created_at: string
}

/** An entry as the leads see it: storage paths are never sent to the browser. */
export type ConcernEntryView = Omit<ConcernEntryRow, "attachments" | "tenant_id"> & {
  author_name: string | null
  attachments: { index: number; name: string; mime: string; size: number }[]
}

export type ConcernListItem = {
  id: string
  kid_id: string
  kid_name: string
  class_name: string | null
  category: ConcernCategory
  status: ConcernStatus
  observed_at: string
  observed_by_name: string | null
  updated_at: string
}

export type ConcernDetail = {
  concern: Concern
  kid: { id: string; name: string; class_name: string | null; location_id: string | null; location_name: string | null }
  observed_by_name: string | null
  entries: ConcernEntryView[]
  steps: FlowStep[]
  /** The KESB of the child's location (tenant_settings 'child_protection.kesb_contacts'), if set. */
  kesb_contact: KesbContact | null
}

/** All a submitter gets back: they can't read the concern afterwards. */
export type SubmitReceipt = { id: string; submitted_at: string }

/** A child as the report form lists them (any staff member): name and class only. */
export type ReportableChild = { id: string; name: string; class_name: string | null }

export type ChildProtectionSetup = {
  is_owner: boolean
  leads: { id: string; name: string }[]
  /** Active staff the Owner can name as leads (Owner only, else empty). */
  candidates: { id: string; name: string }[]
  locations: { id: string; name: string }[]
  kesb_contacts: KesbContact[]
}

export type ConcernAccessLog = SensitiveAccessEntry[]

export type UploadFile = { name: string; type: string; size: number; bytes: Uint8Array }
