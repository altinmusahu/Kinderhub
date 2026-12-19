import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { kidHealthAccess } from "@/lib/permissions/kid-access"
import { KidHealthService } from "@/app/api/modules/kid_health/kid_health.service"
import { errorResponse, forbidden, jsonBody, kidName, loadKid, notFound } from "../../../../../_shared"

type Params = { params: Promise<{ id: string; entity: string; itemId: string }> }

// POST /api/children/:id/health/notes/:noteId/convert — body: an allergy (same fields as
// POST …/health/allergies). Turns a note imported from the old free-text columns into a
// structured allergy and removes the note. Needs kid_health edit.
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id, entity, itemId } = await params
    if (entity !== "notes") return NextResponse.json({ error: "Not found" }, { status: 404 })
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    if (!(await kidHealthAccess(session, kid)).edit) return forbidden("You don't have permission to edit this child's health information")

    const allergy = await KidHealthService.convertLegacyNote({ tenantId: session.tenant_id, userId: session.sub }, kid.id, itemId, await jsonBody(req))
    logActivity(session, "updated", "Health record", kidName(kid), { id: kid.id })
    return NextResponse.json(allergy, { status: 201 })
  } catch (e) {
    return errorResponse(e, "Failed to convert")
  }
}
