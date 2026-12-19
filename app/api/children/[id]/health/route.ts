import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { kidHealthAccess } from "@/lib/permissions/kid-access"
import { KidHealthService } from "@/app/api/modules/kid_health/kid_health.service"
import { errorResponse, forbidden, loadKid, notFound } from "../../_shared"

type Params = { params: Promise<{ id: string }> }

// The child's health record. Every successful call writes a sensitive_data_access_log 'view' row
// (before the data is read — if logging fails, nothing is returned).
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    const access = await kidHealthAccess(session, kid)
    if (!access.view) return forbidden("You don't have permission to view this child's health information")

    const record = await KidHealthService.getRecord({ tenantId: session.tenant_id, userId: session.sub }, kid.id)
    return NextResponse.json({ ...record, access }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    return errorResponse(e, "Failed to load health information")
  }
}
