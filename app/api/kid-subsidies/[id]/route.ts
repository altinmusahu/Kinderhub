import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { SubsidiesService } from "@/app/api/modules/subsidies/subsidies.service"
import { billingErrorResponse, forbidden, readBody } from "@/app/api/billing/_shared"

type Ctx = { params: Promise<{ id: string }> }

// PUT /api/kid-subsidies/:id — the whole decision (status, dates, amount, confirmed %).
export async function PUT(req: Request, { params }: Ctx) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "edit"))) return forbidden()
    const { subsidy, kidName } = await SubsidiesService.update({ tenantId: session.tenant_id, userId: session.sub }, (await params).id, await readBody(req))
    logActivity(session, "updated", "Child subsidy", kidName, { id: subsidy.kid_id }, { metadata: { subsidy_id: subsidy.id, status: subsidy.status } })
    return NextResponse.json(subsidy)
  } catch (e) {
    return billingErrorResponse(e, "Failed to save the subsidy")
  }
}

// DELETE /api/kid-subsidies/:id — only decisions not on any invoice (else: set to Ended).
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "edit"))) return forbidden()
    const { subsidy, kidName } = await SubsidiesService.delete({ tenantId: session.tenant_id, userId: session.sub }, (await params).id)
    logActivity(session, "deleted", "Child subsidy", kidName, { id: subsidy.kid_id }, { metadata: { subsidy_id: subsidy.id } })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return billingErrorResponse(e, "Failed to delete the subsidy")
  }
}
