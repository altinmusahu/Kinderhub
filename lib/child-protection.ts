// Child protection (Kinderschutz): constants, settings schemas and the guided flow. Pure — shared by
// the server module (app/api/modules/child_protection) and client components.
//
// Restricted data: concerns and their entries never go to activities details, search, exports,
// notifications text or the AI assistant. Access = the Owner + the leads in tenant_settings
// 'child_protection.leads' (lib/permissions/child-protection.ts); no role can grant it.

import { z } from "zod"

export const CONCERN_CATEGORIES = ["physical", "emotional", "neglect", "sexual", "domestic_situation", "other"] as const
export type ConcernCategory = typeof CONCERN_CATEGORIES[number]
export const CONCERN_CATEGORY_LABELS: Record<ConcernCategory, string> = {
  physical: "Physical",
  emotional: "Emotional",
  neglect: "Neglect",
  sexual: "Sexual",
  domestic_situation: "Domestic situation",
  other: "Other",
}

export const CONCERN_STATUSES = ["open", "monitoring", "discussed_with_parents", "reported_to_kesb", "closed"] as const
export type ConcernStatus = typeof CONCERN_STATUSES[number]
export const CONCERN_STATUS_LABELS: Record<ConcernStatus, string> = {
  open: "Open",
  monitoring: "Monitoring",
  discussed_with_parents: "Discussed with parents",
  reported_to_kesb: "Reported to KESB",
  closed: "Closed",
}

/** concern_entries.entry_type. Entries are append-only. */
export const ENTRY_TYPES = ["note", "consultation", "parent_meeting", "decision", "status_change"] as const
export type EntryType = typeof ENTRY_TYPES[number]
export const ENTRY_TYPE_LABELS: Record<EntryType, string> = {
  note: "Note",
  consultation: "Consultation",
  parent_meeting: "Meeting with parents",
  decision: "Decision",
  status_change: "Status change",
}
/** Entries a lead writes by hand; decisions and status changes have their own actions. */
export const MANUAL_ENTRY_TYPES = ["note", "consultation", "parent_meeting"] as const satisfies readonly EntryType[]
export type ManualEntryType = typeof MANUAL_ENTRY_TYPES[number]

export const DECISIONS = ["monitor", "talk_to_parents", "report_to_kesb"] as const
export type Decision = typeof DECISIONS[number]
export const DECISION_LABELS: Record<Decision, string> = {
  monitor: "Monitor",
  talk_to_parents: "Talk to the parents",
  report_to_kesb: "Report to the KESB",
}

/** Attachments: PDF or images, at most 20 MB each, at most 5 per entry (bucket child-protection). */
export const ATTACHMENT_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/heic", "image/webp"] as const
export const ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024
export const ATTACHMENT_MAX_FILES = 5

// ── tenant_settings ─────────────────────────────────────────────────────────────────────────────

/** 'child_protection.leads': who, besides the Owner, may read and work on concerns. Owner-only to change. */
export const leadsSettingSchema = z.object({
  user_ids: z.array(z.string().uuid()).max(20, "At most 20 leads").transform((ids) => [...new Set(ids)]),
}).strict()
export type LeadsSetting = z.infer<typeof leadsSettingSchema>
export const DEFAULT_LEADS: LeadsSetting = { user_ids: [] }

const optionalText = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null)

/** One KESB (child and adult protection authority) per location. */
export const kesbContactSchema = z.object({
  location_id: z.string().uuid(),
  authority: z.string().trim().min(1, "Name the authority").max(160),
  address: optionalText(300),
  phone: optionalText(40),
  email: z.string().trim().email("Use a valid email").max(160).nullish().or(z.literal("")).transform((v) => v || null),
  notes: optionalText(1000),
}).strict()
export type KesbContact = z.infer<typeof kesbContactSchema>

/** 'child_protection.kesb_contacts'. */
export const kesbContactsSettingSchema = z.object({
  contacts: z.array(kesbContactSchema).max(200),
}).strict().refine((v) => new Set(v.contacts.map((c) => c.location_id)).size === v.contacts.length, {
  message: "One KESB contact per location", path: ["contacts"],
})
export type KesbContactsSetting = z.infer<typeof kesbContactsSettingSchema>
export const DEFAULT_KESB_CONTACTS: KesbContactsSetting = { contacts: [] }

// ── Guided flow: facts → consult a lead → decision ─────────────────────────────────────────────

export type FlowStep = { key: "facts" | "consult" | "decision"; label: string; done: boolean; hint: string }

/**
 * Where a concern stands in the guided flow. A decision needs at least one consultation first
 * (enforced by the service too); a decision to talk to the parents is followed by a recorded
 * meeting with the parents.
 */
export function flowSteps(input: { entryTypes: EntryType[]; decisions: Decision[] }): FlowStep[] {
  const consulted = input.entryTypes.includes("consultation")
  const decided = input.decisions.length > 0
  return [
    { key: "facts", label: "Facts", done: true, hint: "What was seen or heard, the child's own words, what was done." },
    { key: "consult", label: "Consult a lead", done: consulted, hint: "Talk it through with a lead (or a specialist service) and record it." },
    { key: "decision", label: "Decision", done: decided, hint: "Monitor, talk to the parents or report to the KESB, with your reasoning." },
  ]
}

/** The status a decision moves the concern to. Talking to the parents keeps it open until the meeting is recorded. */
export function statusAfterDecision(decision: Decision, current: ConcernStatus): ConcernStatus {
  if (decision === "monitor") return "monitoring"
  if (decision === "report_to_kesb") return "reported_to_kesb"
  return current === "closed" ? "open" : current
}

/** The status after a recorded meeting with the parents (a KESB report stays the status that counts). */
export function statusAfterParentMeeting(current: ConcernStatus): ConcernStatus {
  return current === "reported_to_kesb" ? current : "discussed_with_parents"
}

/** Manual status changes: only closing (with a reason) and reopening. The rest follows the flow. */
export const MANUAL_STATUSES = ["closed", "open", "monitoring"] as const satisfies readonly ConcernStatus[]
export type ManualStatus = typeof MANUAL_STATUSES[number]
