import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { FamiliesService } from "@/app/api/modules/families/families.service"
import { ActivitiesService } from "@/app/api/modules/activities/activities.service"

type Params = { params: Promise<{ id: string }> }

// Activity about this family only: the family, its parents, its kids, their documents and its
// billing records (matched on activities.entity_id — rows logged before entity ids existed don't appear).
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params

    const allowed = await can(session, "families", "view", id)
    if (!allowed) return NextResponse.json({ error: "You don't have permission to view this family" }, { status: 403 })

    const entityIds = await FamiliesService.getActivityEntityIds(id, session.tenant_id)
    const activities = await ActivitiesService.getForEntities(session.tenant_id, entityIds)
    return NextResponse.json(activities)
  } catch (error) {
    const status = error instanceof Error && error.message === "Unauthorized" ? 401
      : error instanceof Error && error.message === "Family not found" ? 404 : 500
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to fetch activity" }, { status })
  }
}
