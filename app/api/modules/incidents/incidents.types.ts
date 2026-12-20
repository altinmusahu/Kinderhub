// incidents: one row per incident, extended in 20261220120000 (workflow columns). Text "enums"
// are validated with Zod (incidents.validation.ts); legacy values are normalised on read.

export const INCIDENT_TYPES = ["injury", "illness", "behaviour", "allergy_reaction", "medication_error", "near_miss", "other"] as const
export type IncidentType = typeof INCIDENT_TYPES[number]

/** Types whose details are health data: "incident_health" resource, every access logged (D6). */
export const HEALTH_INCIDENT_TYPES = ["injury", "illness", "allergy_reaction", "medication_error"] as const satisfies readonly IncidentType[]
export const isHealthIncidentType = (t: string): boolean => (HEALTH_INCIDENT_TYPES as readonly string[]).includes(t)

export const INCIDENT_SEVERITIES = ["minor", "moderate", "serious"] as const
export type IncidentSeverity = typeof INCIDENT_SEVERITIES[number]

export const INCIDENT_STATUSES = ["draft", "submitted", "reviewed", "acknowledged", "closed"] as const
export type IncidentStatus = typeof INCIDENT_STATUSES[number]

export const NOTIFIED_METHODS = ["in_person", "phone", "app", "email"] as const
export type NotifiedMethod = typeof NOTIFIED_METHODS[number]

/** Owner/Admin get a notification for these (on submit). */
export const needsEscalation = (i: { severity: string; incident_type: string }): boolean =>
  i.severity === "serious" || i.incident_type === "allergy_reaction" || i.incident_type === "medication_error"

export const INCIDENT_TYPE_LABELS: Record<IncidentType, string> = {
  injury: "Injury", illness: "Illness", behaviour: "Behaviour", allergy_reaction: "Allergy reaction",
  medication_error: "Medication error", near_miss: "Near miss", other: "Other",
}
export const SEVERITY_LABELS: Record<IncidentSeverity, string> = { minor: "Minor", moderate: "Moderate", serious: "Serious" }
export const STATUS_LABELS: Record<IncidentStatus, string> = {
  draft: "Draft", submitted: "Submitted", reviewed: "Reviewed", acknowledged: "Acknowledged", closed: "Closed",
}
export const NOTIFIED_METHOD_LABELS: Record<NotifiedMethod, string> = { in_person: "In person", phone: "Phone", app: "App", email: "Email" }

/** The stored row (as normalised by the repository). */
export type Incident = {
  id: string
  tenant_id: string
  kid_id: string
  class_id: string | null
  reported_by: string
  incident_type: IncidentType
  severity: IncidentSeverity
  status: IncidentStatus
  occurred_at: string
  location_text: string | null
  description: string
  action_taken: string | null
  first_aid_given: string | null
  witnesses_text: string | null
  parent_notified: boolean
  notified_at: string | null
  notified_method: NotifiedMethod | null
  reviewed_by: string | null
  reviewed_at: string | null
  parent_ack_at: string | null
  parent_ack_by_parent_id: string | null
  parent_ack_comment: string | null
  follow_up_needed: boolean
  follow_up_notes: string | null
  created_at: string
  updated_at: string | null
}

/** Health detail fields: hidden (null) on health-type incidents without incident_health view. */
export const HEALTH_DETAIL_FIELDS = ["description", "action_taken", "first_aid_given", "follow_up_notes", "parent_ack_comment"] as const

export type IncidentActions = { edit: boolean; submit: boolean; review: boolean; notify: boolean; close: boolean; delete: boolean; attach: boolean }

/** What the API returns to staff. */
export type IncidentView = Omit<Incident, "description" | "action_taken" | "first_aid_given" | "follow_up_notes" | "parent_ack_comment"> & {
  description: string | null
  action_taken: string | null
  first_aid_given: string | null
  follow_up_notes: string | null
  parent_ack_comment: string | null
  kid_name: string | null
  reported_by_name: string | null
  reviewed_by_name: string | null
  parent_ack_by_name: string | null
  is_health: boolean
  /** True when health details were withheld (no incident_health view). */
  details_hidden: boolean
  actions: IncidentActions
}

/** What a parent sees on /p/<token>: the report, without internal notes or witness names. */
export type IncidentParentView = {
  kid_name: string
  occurred_at: string
  incident_type: IncidentType
  severity: IncidentSeverity
  location_text: string | null
  description: string
  first_aid_given: string | null
  action_taken: string | null
  kita_name: string | null
}

export type IncidentAttachment = { id: string; name: string; url: string | null; created_at: string }
