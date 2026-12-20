import type { SessionPayload } from "@/lib/auth"
import { can, getMyPermissionLevel } from "./can"
import { isClassLead, isClassLeadOrAssistant, isKidInOwnClass } from "./ownership"
import { canViewKid, type HealthAccess, type KidRef } from "./kid-access"

const NONE: HealthAccess = { view: false, edit: false, full: false }

/**
 * Access to the health details of incidents ("incident_health", sensitive — D6) in one class:
 *   full     → every incident (Owner/Admin by default)
 *   own_only → incidents in classes the caller leads or assists (Lead Teacher, Assistant)
 *   edit     → view + edit, in classes the caller can open
 *   view     → view only, in classes the caller can open
 */
export async function incidentHealthAccessForClass(session: SessionPayload, classId: string | null): Promise<HealthAccess> {
  const level = await getMyPermissionLevel(session, "incident_health")
  switch (level) {
    case "full":
      return { view: true, edit: true, full: true }
    case "own_only": {
      const own = !!classId && (await isClassLeadOrAssistant(session, classId))
      return { view: own, edit: own, full: false }
    }
    case "edit":
    case "view": {
      const visible = !!classId && (await can(session, "classes", "view", classId))
      return { view: visible, edit: visible && level === "edit", full: false }
    }
    default:
      return NONE
  }
}

/** Same, for one child's incidents (child profile; incidents without a class). */
export async function incidentHealthAccessForKid(session: SessionPayload, kid: KidRef): Promise<HealthAccess> {
  const level = await getMyPermissionLevel(session, "incident_health")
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
      return NONE
  }
}

/** May the caller see incidents of this class (null = incident recorded without a class)? */
export async function canViewIncidentsOf(session: SessionPayload, classId: string | null): Promise<boolean> {
  if (classId) return can(session, "incidents", "view", { class_id: classId })
  const level = await getMyPermissionLevel(session, "incidents")
  return level === "view" || level === "edit" || level === "full"
}

/**
 * Reviewers ("lead/admin"): incidents level full (Owner/Admin by default), or the class's lead
 * teacher on own_only. Assistants and plain edit roles report, but don't review or close.
 */
export async function canReviewIncidents(session: SessionPayload, classId: string | null): Promise<boolean> {
  const level = await getMyPermissionLevel(session, "incidents")
  if (level === "full") return true
  if (level === "own_only" && classId) return isClassLead(session, classId)
  return false
}
