import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { BillingService } from "@/app/api/modules/billing/billing.service"
import { billingErrorResponse, forbidden, readBody } from "../_shared"

export async function GET() {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "view"))) return forbidden("You don't have permission to view billing")
    return NextResponse.json(await BillingService.tariffs(session.tenant_id))
  } catch (e) {
    return billingErrorResponse(e, "Failed to load tariffs")
  }
}

export async function POST(req: Request) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "full"))) return forbidden("Only billing managers can change tariffs")
    const t = await BillingService.saveTariff({ tenantId: session.tenant_id, userId: session.sub }, null, await readBody(req))
    logActivity(session, "added", "Tariff", t.name, { id: t.id })
    return NextResponse.json(t, { status: 201 })
  } catch (e) {
    return billingErrorResponse(e, "Failed to save the tariff")
  }
}
