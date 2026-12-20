import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { SubsidiesService } from "@/app/api/modules/subsidies/subsidies.service"
import { billingErrorResponse, forbidden, readBody } from "@/app/api/billing/_shared"

type Ctx = { params: Promise<{ id: string }> }

// GET /api/children/:id/subsidies — the child's subsidy decisions (letters, care-% warnings) and
// the place confirmation per current / coming booking (for voucher portals such as kiBon).
export async function GET(_req: Request, { params }: Ctx) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "view"))) return forbidden("You don't have permission to view billing")
    return NextResponse.json(await SubsidiesService.forKid(session.tenant_id, (await params).id))
  } catch (e) {
    return billingErrorResponse(e, "Failed to load subsidies")
  }
}

// POST /api/children/:id/subsidies — record a decision.
export async function POST(req: Request, { params }: Ctx) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "edit"))) return forbidden()
    const { subsidy, kidName } = await SubsidiesService.create({ tenantId: session.tenant_id, userId: session.sub }, (await params).id, await readBody(req))
    logActivity(session, "added", "Child subsidy", kidName, { id: subsidy.kid_id }, { metadata: { subsidy_id: subsidy.id, status: subsidy.status } })
    return NextResponse.json(subsidy, { status: 201 })
  } catch (e) {
    return billingErrorResponse(e, "Failed to save the subsidy")
  }
}
