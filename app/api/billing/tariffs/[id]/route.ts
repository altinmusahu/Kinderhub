import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { BillingService } from "@/app/api/modules/billing/billing.service"
import { billingErrorResponse, forbidden, readBody } from "../../_shared"

type Ctx = { params: Promise<{ id: string }> }

export async function PUT(req: Request, { params }: Ctx) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "full"))) return forbidden("Only billing managers can change tariffs")
    const t = await BillingService.saveTariff({ tenantId: session.tenant_id, userId: session.sub }, (await params).id, await readBody(req))
    logActivity(session, "updated", "Tariff", t.name, { id: t.id })
    return NextResponse.json(t)
  } catch (e) {
    return billingErrorResponse(e, "Failed to save the tariff")
  }
}

export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "full"))) return forbidden("Only billing managers can change tariffs")
    const t = await BillingService.deleteTariff({ tenantId: session.tenant_id, userId: session.sub }, (await params).id)
    logActivity(session, "deleted", "Tariff", t.name, { id: t.id })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return billingErrorResponse(e, "Failed to delete the tariff")
  }
}
