import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { IncidentsService } from "@/app/api/modules/incidents/incidents.service"
import { classIncidentPerms } from "@/app/api/modules/incidents/incidents.access"
import { incidentErrorResponse, readJson } from "../../_shared"

type Params = { params: Promise<{ id: string; incidentId: string }> }

const VERB = { submit: "submitted", review: "reviewed", notify: "parent_notified", close: "closed" } as const

// POST /api/classes/:id/incidents/:incidentId/transition
//   { action: "submit" | "review" | "close" } or { action: "notify", method, parent_id }
// The service enforces the order and who may do what. notify returns the parent's link.
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id, incidentId } = await params
    const p = await classIncidentPerms(session, id)
    const body = await readJson(req)
    const result = await IncidentsService.transition(
      { tenantId: session.tenant_id, userId: session.sub }, id, incidentId, body, p, { origin: req.nextUrl.origin },
    )
    const action = (body as { action?: keyof typeof VERB }).action
    logActivity(session, "updated", "Incident", result.incident.kid_name ?? undefined, { id: incidentId },
      { action: action ? VERB[action] : undefined, metadata: { status: result.incident.status, method: result.incident.notified_method } })
    return NextResponse.json(result)
  } catch (e) {
    return incidentErrorResponse(e, "Failed to update incident")
  }
}
