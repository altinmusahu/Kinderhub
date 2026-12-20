import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { IncidentsService } from "@/app/api/modules/incidents/incidents.service"
import { classIncidentPerms } from "@/app/api/modules/incidents/incidents.access"
import { incidentErrorResponse, readJson } from "../_shared"

type Params = { params: Promise<{ id: string; incidentId: string }> }

// PATCH /api/classes/:id/incidents/:incidentId — edit a draft/submitted report, or follow-up notes.
export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id, incidentId } = await params
    const p = await classIncidentPerms(session, id)
    const incident = await IncidentsService.update({ tenantId: session.tenant_id, userId: session.sub }, id, incidentId, (await readJson(req)) as never, p)
    logActivity(session, "updated", "Incident", incident.kid_name ?? undefined, { id: incident.id })
    return NextResponse.json(incident)
  } catch (e) {
    return incidentErrorResponse(e, "Failed to update incident")
  }
}

// DELETE /api/classes/:id/incidents/:incidentId — only before review (incidents full).
export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id, incidentId } = await params
    const p = await classIncidentPerms(session, id)
    const removed = await IncidentsService.remove({ tenantId: session.tenant_id, userId: session.sub }, id, incidentId, p)
    logActivity(session, "deleted", "Incident", removed.kid_name ?? undefined, { id: incidentId })
    return new NextResponse(null, { status: 204 })
  } catch (e) {
    return incidentErrorResponse(e, "Failed to delete incident")
  }
}
