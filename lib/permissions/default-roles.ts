import type { PermissionLevel, ResourceKey } from "./resources"

export type DefaultRole = {
  name: string
  color: string
  is_system: boolean
  is_owner_role: boolean
  permissions: Record<ResourceKey, PermissionLevel>
}

export const DEFAULT_ROLES: DefaultRole[] = [
  {
    name: "Owner",
    color: "#8B5CF6",
    is_system: true,
    is_owner_role: true,
    permissions: {
      families: "full",
      staff: "full",
      roster: "full",
      staff_checks: "full",
      child_protection: "none",
      payroll: "full",
      classes: "full",
      kid_health: "full",
      attendance: "full",
      incidents: "full",
      incident_health: "full",
      curriculum: "full",
      hub: "full",
      documents: "full",
      food_supplies: "full",
      billing: "full",
      enrollment: "full",
      messages: "full",
      calendar: "full",
      settings: "full",
      legal_entity: "full",
    },
  },
  {
    name: "Admin",
    color: "#F59E0B",
    is_system: true,
    is_owner_role: false,
    permissions: {
      families: "full",
      staff: "full",
      roster: "full",
      staff_checks: "full",
      child_protection: "none",
      payroll: "full",
      classes: "full",
      kid_health: "full",
      attendance: "full",
      incidents: "full",
      incident_health: "full",
      curriculum: "full",
      hub: "full",
      documents: "full",
      food_supplies: "full",
      billing: "full",
      enrollment: "full",
      messages: "full",
      calendar: "full",
      settings: "full",
      legal_entity: "none",
    },
  },
  {
    name: "Lead Teacher",
    color: "#3B82F6",
    is_system: true,
    is_owner_role: false,
    permissions: {
      families: "own_only",   // view (own_only) — covers children too, no separate resource
      staff: "none",
      roster: "view",
      staff_checks: "none",
      child_protection: "none",
      payroll: "none",
      classes: "own_only",    // full (own_only)
      kid_health: "own_only", // view + edit, children in their own classes
      attendance: "own_only", // full (own_only)
      incidents: "own_only",  // full (own_only)
      incident_health: "own_only", // view + edit, incidents in their own classes
      curriculum: "own_only", // full (own_only)
      hub: "own_only",        // full (own_only)
      documents: "own_only",  // view (own_only)
      food_supplies: "none",
      billing: "none",
      enrollment: "none",
      messages: "edit",
      calendar: "edit",
      settings: "none",
      legal_entity: "none",
    },
  },
  {
    name: "Assistant",
    color: "#10B981",
    is_system: true,
    is_owner_role: false,
    permissions: {
      families: "own_only",   // view (own_only) — covers children too, no separate resource
      staff: "none",
      roster: "view",
      staff_checks: "none",
      child_protection: "none",
      payroll: "none",
      classes: "own_only",    // edit (own_only)
      kid_health: "view",     // only children in classes they can open
      attendance: "own_only", // edit (own_only)
      incidents: "own_only",  // edit (own_only)
      incident_health: "own_only", // first responders: view + edit, own classes
      curriculum: "own_only", // view (own_only)
      hub: "own_only",        // edit (own_only)
      documents: "own_only",  // view (own_only)
      food_supplies: "none",
      billing: "none",
      enrollment: "none",
      messages: "view",
      calendar: "view",
      settings: "none",
      legal_entity: "none",
    },
  },
  {
    name: "Staff",
    color: "#6B7280",
    is_system: true,
    is_owner_role: false,
    permissions: {
      families: "none",
      staff: "own_only",      // view (own_only)
      roster: "view",
      staff_checks: "none",
      child_protection: "none",
      payroll: "none",
      classes: "none",
      kid_health: "none",
      attendance: "none",
      incidents: "none",
      incident_health: "none",
      curriculum: "none",
      hub: "none",
      documents: "none",
      food_supplies: "full",
      billing: "none",
      enrollment: "none",
      messages: "none",
      calendar: "view",
      settings: "none",
      legal_entity: "none",
    },
  },
]
