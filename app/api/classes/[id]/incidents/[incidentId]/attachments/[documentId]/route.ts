import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { IncidentsService } from "@/app/api/modules/incidents/incidents.service"
import { classIncidentPerms } from "@/app/api/modules/incidents/incidents.access"
import { incidentErrorResponse } from "../../../_shared"

type Params = { params: Promise<{ id: string; incidentId: string; documentId: string }> }

// DELETE /api/classes/:id/incidents/:incidentId/attachments/:documentId
export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id, incidentId, documentId } = await params
    const p = await classIncidentPerms(session, id)
    await IncidentsService.removeAttachment({ tenantId: session.tenant_id, userId: session.sub }, id, incidentId, documentId, p)
    logActivity(session, "deleted", "Incident attachment", undefined, { id: incidentId }, { metadata: { document_id: documentId } })
    return new NextResponse(null, { status: 204 })
  } catch (e) {
    return incidentErrorResponse(e, "Failed to remove attachment")
  }
}
