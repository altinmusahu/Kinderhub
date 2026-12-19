import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { canEditKidCare, canViewKid } from "@/lib/permissions/kid-access"
import { KidsService } from "@/app/api/modules/kids/kids.service"
import { errorResponse, forbidden, jsonBody, kidName, loadKid, notFound } from "../../_shared"

type Params = { params: Promise<{ id: string }> }

// Dietary preferences (vegetarian, no pork…): not health data, visible to anyone who can see the child.
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    if (!(await canViewKid(session, kid))) return forbidden("You don't have permission to view this child")
    return NextResponse.json(await KidsService.getDiet(session.tenant_id, kid.id))
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PUT(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    if (!(await canEditKidCare(session, kid))) return forbidden("You don't have permission to edit this child")
    const diet = await KidsService.saveDiet(session.tenant_id, kid.id, session.sub, await jsonBody(req))
    logActivity(session, "updated", "Diet", kidName(kid), { id: kid.id })
    return NextResponse.json(diet)
  } catch (e) {
    return errorResponse(e, "Failed to save")
  }
}
