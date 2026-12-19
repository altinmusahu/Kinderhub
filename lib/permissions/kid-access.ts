import { supabaseAdmin } from "@/lib/supabase-admin"
import type { SessionPayload } from "@/lib/auth"
import { can, getMyPermissionLevel } from "./can"
import { isClassLeadOrAssistant, isKidInOwnClass } from "./ownership"

/** The fields every child permission decision needs. Always loaded tenant-scoped first. */
export type KidRef = { id: string; family_id: string | null; class_id: string | null }

export type HealthAccess = { view: boolean; edit: boolean; full: boolean }
const NO_HEALTH: HealthAccess = { view: false, edit: false, full: false }

/** May the caller open this child's profile? Through the family, or through the child's class. */
export async function canViewKid(session: SessionPayload, kid: KidRef): Promise<boolean> {
  if (kid.family_id && (await can(session, "families", "view", kid.family_id))) return true
  if (kid.class_id && (await can(session, "classes", "view", kid.class_id))) return true
  return false
}

/** Pickups, emergency contacts, diet: family data, edited by whoever may edit the family. */
export async function canEditKidCare(session: SessionPayload, kid: KidRef): Promise<boolean> {
  return !!kid.family_id && (await can(session, "families", "edit", kid.family_id))
}

/**
 * Health access for one child ("kid_health" resource):
 *   full     → everything, every child (Owner/Admin by default); also the access log.
 *   edit     → view + edit, for children the caller can otherwise see.
 *   view     → view only, for children the caller can otherwise see (Assistant: own classes).
 *   own_only → view + edit, children in classes the caller leads or assists (Lead Teacher).
 */
export async function kidHealthAccess(session: SessionPayload, kid: KidRef): Promise<HealthAccess> {
  const level = await getMyPermissionLevel(session, "kid_health")
  switch (level) {
    case "full":
      return { view: true, edit: true, full: true }
    case "own_only": {
      const own = await isKidInOwnClass(session, kid.id)
      return { view: own, edit: own, full: false }
    }
    case "edit":
    case "view": {
      const visible = await canViewKid(session, kid)
      return { view: visible, edit: visible && level === "edit", full: false }
    }
    default:
      return NO_HEALTH
  }
}

/** Health access for a whole class (roster card, allergy sheet, menu allergen names). */
export async function classHealthAccess(session: SessionPayload, classId: string): Promise<HealthAccess> {
  const level = await getMyPermissionLevel(session, "kid_health")
  switch (level) {
    case "full":
      return { view: true, edit: true, full: true }
    case "own_only": {
      const own = await isClassLeadOrAssistant(session, classId)
      return { view: own, edit: own, full: false }
    }
    case "edit":
    case "view": {
      const visible = await can(session, "classes", "view", classId)
      return { view: visible, edit: visible && level === "edit", full: false }
    }
    default:
      return NO_HEALTH
  }
}

/** Is the caller on their tenant's Owner role? (Health export is Owner-only.) */
export async function isOwner(session: SessionPayload): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("users")
    .select("role:roles!users_role_id_fkey ( is_owner_role, tenant_id )")
    .eq("id", session.sub)
    .eq("tenant_id", session.tenant_id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  const role = Array.isArray(data?.role) ? data?.role[0] : data?.role
  return !!role && role.tenant_id === session.tenant_id && role.is_owner_role === true
}
