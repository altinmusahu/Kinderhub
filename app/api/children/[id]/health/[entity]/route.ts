import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { kidHealthAccess } from "@/lib/permissions/kid-access"
import { KidHealthService, isHealthEntity } from "@/app/api/modules/kid_health/kid_health.service"
import { errorResponse, forbidden, jsonBody, kidName, loadKid, notFound } from "../../../_shared"

type Params = { params: Promise<{ id: string; entity: string }> }

// POST /api/children/:id/health/{allergies|notes|medications|medication-logs}
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id, entity } = await params
    if (!isHealthEntity(entity)) return NextResponse.json({ error: "Not found" }, { status: 404 })
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    if (!(await kidHealthAccess(session, kid)).edit) return forbidden("You don't have permission to edit this child's health information")

    const row = await KidHealthService.create({ tenantId: session.tenant_id, userId: session.sub }, kid.id, entity, await jsonBody(req))
    logActivity(session, "added", "Health record", kidName(kid), { id: kid.id })
    return NextResponse.json(row, { status: 201 })
  } catch (e) {
    return errorResponse(e, "Failed to save")
  }
}
