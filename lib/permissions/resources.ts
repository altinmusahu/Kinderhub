export const RESOURCES = [
  { key: "families", label: "Families" },
  { key: "staff", label: "Staff" },
  // Weekly shift roster, ratio rules and the monthly ratio compliance report.
  { key: "roster", label: "Roster & ratios" },
  // Sensitive (nFADP): staff compliance checks (diplomas, first aid, criminal-record checks).
  // Every view/edit/export is logged. No "own only": staff must not edit their own checks.
  { key: "staff_checks", label: "Staff checks" },
  { key: "payroll", label: "Payroll" },
  { key: "classes", label: "Classes" },
  // Sensitive (nFADP): allergies, medication, medical notes. Every view/edit/export is logged.
  { key: "kid_health", label: "Child health" },
  { key: "attendance", label: "Attendance" },
  { key: "incidents", label: "Incidents" },
  // Sensitive (nFADP): health details of injury / illness / allergy-reaction / medication-error
  // incidents. Every view/edit/export is logged.
  { key: "incident_health", label: "Incident health details" },
  { key: "curriculum", label: "Curriculum & Checklist" },
  { key: "hub", label: "Class Hub" },
  { key: "documents", label: "Documents" },
  { key: "food_supplies", label: "Food & Supplies" },
  { key: "billing", label: "Billing" },
  // Enrollment pipeline (prospective families), bookings and enrollment contracts.
  { key: "enrollment", label: "Enrollment" },
  { key: "messages", label: "Messages" },
  { key: "calendar", label: "Calendar" },
  { key: "settings", label: "Settings" },
  { key: "legal_entity", label: "Legal & Registration" },
] as const

export type ResourceKey = typeof RESOURCES[number]["key"]
export type PermissionLevel = "none" | "view" | "edit" | "full" | "own_only"

// Resources where "own_only" means a direct ownership match (e.g. classes.lead_user_id / staff.id
// equal to the logged-in user), selectable from the Roles & Permissions UI. Other resources may
// still resolve "own_only" internally (derived via a class/kid lookup, e.g. curriculum, incidents)
// for roles configured before this restriction, but that level is no longer offered as a new choice.
export const OWN_ONLY_RESOURCES: ResourceKey[] = ["classes", "staff", "kid_health", "incident_health"]

export function supportsOwnOnly(resource: ResourceKey): boolean {
  return OWN_ONLY_RESOURCES.includes(resource)
}

export const PERMISSION_LEVELS: { value: PermissionLevel; label: string }[] = [
  { value: "none", label: "No access" },
  { value: "view", label: "View" },
  { value: "edit", label: "Edit" },
  { value: "full", label: "Full" },
  { value: "own_only", label: "Own only" },
]

export function isResourceKey(value: string): value is ResourceKey {
  return RESOURCES.some((r) => r.key === value)
}
