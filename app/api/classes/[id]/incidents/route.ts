import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { IncidentsService } from "@/app/api/modules/incidents/incidents.service"
import { classIncidentPerms } from "@/app/api/modules/incidents/incidents.access"
import { incidentErrorResponse, readJson } from "./_shared"

type Params = { params: Promise<{ id: string }> }

// GET /api/classes/:id/incidents — the class's incidents. Health details of health-type incidents
// only with incident_health (logged); otherwise they come back null with details_hidden.
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const p = await classIncidentPerms(session, id)
    if (!p.canView) return NextResponse.json({ error: "You don't have permission to view incidents for this class" }, { status: 403 })
    return NextResponse.json(await IncidentsService.listForClass({ tenantId: session.tenant_id, userId: session.sub }, id, p))
  } catch (e) {
    return incidentErrorResponse(e, "Failed to load incidents")
  }
}

// POST /api/classes/:id/incidents — report an incident (submit: false saves a draft).
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const p = await classIncidentPerms(session, id)
    if (!p.canEdit) return NextResponse.json({ error: "You don't have permission to report incidents for this class" }, { status: 403 })
    const incident = await IncidentsService.create({ tenantId: session.tenant_id, userId: session.sub }, id, (await readJson(req)) as never, p)
    logActivity(session, "added", "Incident", incident.kid_name ?? undefined, { id: incident.id }, { action: incident.status === "draft" ? "drafted" : "submitted" })
    return NextResponse.json(incident, { status: 201 })
  } catch (e) {
    return incidentErrorResponse(e, "Failed to report incident")
  }
}
