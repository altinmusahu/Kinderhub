import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { canViewKid } from "@/lib/permissions/kid-access"
import { IncidentsService } from "@/app/api/modules/incidents/incidents.service"
import { kidIncidentPerms } from "@/app/api/modules/incidents/incidents.access"
import { incidentErrorResponse } from "@/app/api/classes/[id]/incidents/_shared"
import { forbidden, loadKid, notFound } from "../../_shared"

type Params = { params: Promise<{ id: string }> }

// GET /api/children/:id/incidents — the child's incidents the caller may see (per class).
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    if (!(await canViewKid(session, kid))) return forbidden("You don't have permission to view this child")
    return NextResponse.json(await IncidentsService.listForKid({ tenantId: session.tenant_id, userId: session.sub }, kid.id, kidIncidentPerms(session, kid)))
  } catch (e) {
    return incidentErrorResponse(e, "Failed to load incidents")
  }
}
