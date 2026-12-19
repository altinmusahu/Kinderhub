import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { kidHealthAccess } from "@/lib/permissions/kid-access"
import { KidHealthService } from "@/app/api/modules/kid_health/kid_health.service"
import { errorResponse, forbidden, loadKid, notFound } from "../../../_shared"

type Params = { params: Promise<{ id: string }> }

// Who viewed, edited or exported this child's health data. kid_health "full" only (Owner/Admin).
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    if (!(await kidHealthAccess(session, kid)).full) return forbidden("Only Owners and Admins can see the health access log")
    return NextResponse.json(await KidHealthService.getAccessLog(session.tenant_id, kid.id), { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    return errorResponse(e, "Failed to load access log")
  }
}
