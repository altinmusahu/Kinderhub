import type { SessionPayload } from "@/lib/auth"
import { can } from "@/lib/permissions/can"
import type { KidRef } from "@/lib/permissions/kid-access"
import {
  canReviewIncidents, canViewIncidentsOf, incidentHealthAccessForClass, incidentHealthAccessForKid,
} from "@/lib/permissions/incident-access"
import type { IncidentPerms, PermsFor } from "./incidents.service"

/** What the caller may do with incidents of one class (all checks tenant-scoped through can()). */
export async function classIncidentPerms(session: SessionPayload, classId: string): Promise<IncidentPerms> {
  const [canView, canEdit, canDelete, canReview, health] = await Promise.all([
    can(session, "incidents", "view", { class_id: classId }),
    can(session, "incidents", "edit", { class_id: classId }),
    can(session, "incidents", "full", { class_id: classId }),
    canReviewIncidents(session, classId),
    incidentHealthAccessForClass(session, classId),
  ])
  return { canView, canEdit, canDelete, canReview: canView && canReview, health }
}

/** For a child's incidents: per class; incidents without a class are read-only. */
export function kidIncidentPerms(session: SessionPayload, kid: KidRef): PermsFor {
  return async (classId) => {
    if (classId) return classIncidentPerms(session, classId)
    const [canView, health] = await Promise.all([canViewIncidentsOf(session, null), incidentHealthAccessForKid(session, kid)])
    return { canView, canEdit: false, canDelete: false, canReview: false, health }
  }
}
