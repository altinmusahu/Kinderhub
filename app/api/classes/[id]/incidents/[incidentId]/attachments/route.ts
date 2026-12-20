import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { IncidentsService, IncidentInvalidError } from "@/app/api/modules/incidents/incidents.service"
import { classIncidentPerms } from "@/app/api/modules/incidents/incidents.access"
import { incidentErrorResponse } from "../../_shared"

type Params = { params: Promise<{ id: string; incidentId: string }> }

// GET /api/classes/:id/incidents/:incidentId/attachments — photos / PDFs (documents, entity_type 'incident').
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id, incidentId } = await params
    const p = await classIncidentPerms(session, id)
    return NextResponse.json(await IncidentsService.listAttachments({ tenantId: session.tenant_id, userId: session.sub }, id, incidentId, p))
  } catch (e) {
    return incidentErrorResponse(e, "Failed to load attachments")
  }
}

// POST (multipart, field "file") — attach a file to an open incident.
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id, incidentId } = await params
    const p = await classIncidentPerms(session, id)
    const file = (await req.formData().catch(() => null))?.get("file")
    if (!(file instanceof File)) throw new IncidentInvalidError("No file provided")
    const attachment = await IncidentsService.addAttachment({ tenantId: session.tenant_id, userId: session.sub }, id, incidentId, file, p)
    logActivity(session, "added", "Incident attachment", undefined, { id: incidentId }, { metadata: { document_id: attachment.id } })
    return NextResponse.json(attachment, { status: 201 })
  } catch (e) {
    return incidentErrorResponse(e, "Failed to attach file")
  }
}
