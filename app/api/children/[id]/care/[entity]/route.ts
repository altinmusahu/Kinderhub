import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { canEditKidCare } from "@/lib/permissions/kid-access"
import { CARE_ENTITY_LABEL, KidCareService, isCareEntity } from "@/app/api/modules/kid_care/kid_care.service"
import { errorResponse, forbidden, jsonBody, loadKid, notFound } from "../../../_shared"

type Params = { params: Promise<{ id: string; entity: string }> }

// POST /api/children/:id/care/{contacts|authorised|restrictions}
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id, entity } = await params
    if (!isCareEntity(entity)) return NextResponse.json({ error: "Not found" }, { status: 404 })
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    if (!(await canEditKidCare(session, kid))) return forbidden("You don't have permission to edit this child's pickup information")

    const row = await KidCareService.create(session.tenant_id, session.sub, kid, entity, await jsonBody(req))
    const name = "person_name" in row ? row.person_name : row.name
    logActivity(session, "added", CARE_ENTITY_LABEL[entity], name, { id: kid.id })
    return NextResponse.json(row, { status: 201 })
  } catch (e) {
    return errorResponse(e, "Failed to save")
  }
}
