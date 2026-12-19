import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { kidHealthAccess } from "@/lib/permissions/kid-access"
import { KidHealthService, isHealthEntity } from "@/app/api/modules/kid_health/kid_health.service"
import { errorResponse, forbidden, jsonBody, kidName, loadKid, notFound } from "../../../../_shared"

type Params = { params: Promise<{ id: string; entity: string; itemId: string }> }

async function authorise(params: Params["params"]) {
  const session = await getTenant()
  const { id, entity, itemId } = await params
  if (!isHealthEntity(entity)) return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) }
  const kid = await loadKid(session.tenant_id, id)
  if (!kid) return { error: notFound() }
  const access = await kidHealthAccess(session, kid)
  return { session, kid, entity, itemId, access }
}

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const a = await authorise(params)
    if (a.error) return a.error
    if (!a.access.edit) return forbidden("You don't have permission to edit this child's health information")
    const row = await KidHealthService.update({ tenantId: a.session.tenant_id, userId: a.session.sub }, a.kid.id, a.entity, a.itemId, await jsonBody(req))
    logActivity(a.session, "updated", "Health record", kidName(a.kid), { id: a.kid.id })
    return NextResponse.json(row)
  } catch (e) {
    return errorResponse(e, "Failed to save")
  }
}

// Medication administration records are part of the medical history: only "full" may delete them.
export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const a = await authorise(params)
    if (a.error) return a.error
    const allowed = a.entity === "medication-logs" ? a.access.full : a.access.edit
    if (!allowed) return forbidden("You don't have permission to delete this")
    await KidHealthService.remove({ tenantId: a.session.tenant_id, userId: a.session.sub }, a.kid.id, a.entity, a.itemId)
    logActivity(a.session, "deleted", "Health record", kidName(a.kid), { id: a.kid.id })
    return new NextResponse(null, { status: 204 })
  } catch (e) {
    return errorResponse(e, "Failed to delete")
  }
}
