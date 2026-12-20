import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { SubsidiesService } from "@/app/api/modules/subsidies/subsidies.service"
import { billingErrorResponse, forbidden, readBody } from "../../billing/_shared"

type Ctx = { params: Promise<{ id: string }> }

export async function PUT(req: Request, { params }: Ctx) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "full"))) return forbidden("Only billing managers can change subsidy programmes")
    const p = await SubsidiesService.saveProgram({ tenantId: session.tenant_id, userId: session.sub }, (await params).id, await readBody(req))
    logActivity(session, "updated", "Subsidy programme", p.name, { id: p.id })
    return NextResponse.json(p)
  } catch (e) {
    return billingErrorResponse(e, "Failed to save the programme")
  }
}

// DELETE — only programmes without children's subsidies and without invoices.
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "full"))) return forbidden("Only billing managers can change subsidy programmes")
    const p = await SubsidiesService.deleteProgram({ tenantId: session.tenant_id, userId: session.sub }, (await params).id)
    logActivity(session, "deleted", "Subsidy programme", p.name, { id: p.id })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return billingErrorResponse(e, "Failed to delete the programme")
  }
}
