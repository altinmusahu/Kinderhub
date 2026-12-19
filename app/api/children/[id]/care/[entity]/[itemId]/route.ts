import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { canEditKidCare } from "@/lib/permissions/kid-access"
import { CARE_ENTITY_LABEL, KidCareService, isCareEntity } from "@/app/api/modules/kid_care/kid_care.service"
import { errorResponse, forbidden, jsonBody, loadKid, notFound } from "../../../../_shared"

type Params = { params: Promise<{ id: string; entity: string; itemId: string }> }

async function authorise(params: Params["params"]) {
  const session = await getTenant()
  const { id, entity, itemId } = await params
  if (!isCareEntity(entity)) return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) }
  const kid = await loadKid(session.tenant_id, id)
  if (!kid) return { error: notFound() }
  if (!(await canEditKidCare(session, kid))) return { error: forbidden("You don't have permission to edit this child's pickup information") }
  return { session, kid, entity, itemId }
}

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const a = await authorise(params)
    if (a.error) return a.error
    const row = await KidCareService.update(a.session.tenant_id, a.kid, a.entity, a.itemId, await jsonBody(req))
    const name = "person_name" in row ? row.person_name : row.name
    logActivity(a.session, "updated", CARE_ENTITY_LABEL[a.entity], name, { id: a.kid.id })
    return NextResponse.json(row)
  } catch (e) {
    return errorResponse(e, "Failed to save")
  }
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const a = await authorise(params)
    if (a.error) return a.error
    const { name } = await KidCareService.remove(a.session.tenant_id, a.kid, a.entity, a.itemId)
    logActivity(a.session, "deleted", CARE_ENTITY_LABEL[a.entity], name, { id: a.kid.id })
    return new NextResponse(null, { status: 204 })
  } catch (e) {
    return errorResponse(e, "Failed to delete")
  }
}
