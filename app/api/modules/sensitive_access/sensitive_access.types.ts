// The one read/write audit for sensitive personal data (nFADP): table sensitive_data_access_log.
// Every view, edit or export of sensitive data writes a row through SensitiveAccessService.record()
// BEFORE the data is returned, so there is never an unlogged access.

export const SENSITIVE_RESOURCES = ["kid_health", "incident_health", "staff_checks", "payroll", "child_protection"] as const
export type SensitiveResource = typeof SENSITIVE_RESOURCES[number]

export const SENSITIVE_ACTIONS = ["view", "edit", "export"] as const
export type SensitiveAction = typeof SENSITIVE_ACTIONS[number]

/** Where the data was shown. */
export const SENSITIVE_CONTEXTS = [
  "profile", "class_roster", "menu", "allergy_sheet", "health_export",
  // incident_health
  "class_incidents", "kid_incidents", "incident_report",
  "salary", "payroll_terms", "payroll_run", "payslip", "payroll_annual", "payroll_payment",
  // staff_checks
  "staff_profile", "staff_compliance", "new_hire_report", "new_hire_export", "supervision_report",
  // child_protection (rows are only ever read back by the Owner and the leads)
  "concern_submit", "concern_list", "concern", "concern_attachment", "concern_access_log",
] as const
export type SensitiveContext = typeof SENSITIVE_CONTEXTS[number]

/** What the access was about: one child, a whole class, one staff member, or the whole organisation (exports). */
export const SENSITIVE_SUBJECT_TYPES = ["kid", "class", "tenant", "incident", "user", "concern"] as const
export type SensitiveSubjectType = typeof SENSITIVE_SUBJECT_TYPES[number]

export type SensitiveAccessInput = {
  tenantId: string
  userId: string
  resource: SensitiveResource
  action: SensitiveAction
  context: SensitiveContext
  subjectType: SensitiveSubjectType
  subjectId: string
  /** Children whose records were actually returned. */
  kidIds: string[]
  /** Staff members whose records were actually returned (resource staff_checks). */
  userIds?: string[]
}

export type SensitiveAccessRow = {
  tenant_id: string
  user_id: string
  resource: SensitiveResource
  action: SensitiveAction
  context: SensitiveContext
  subject_type: SensitiveSubjectType
  subject_id: string
  kid_ids: string[]
  /** Only written when non-empty (column default '{}'). */
  user_ids?: string[]
}

/** One row of a child's access log as shown to Owners/Admins. */
export type SensitiveAccessEntry = {
  id: string
  user_id: string
  user_name: string | null
  /** Older rows (before 20261219130000) may carry the interim resource "health". */
  resource: string
  action: SensitiveAction
  context: string
  subject_type: string
  created_at: string
}
