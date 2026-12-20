import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { BillingPaymentsService } from "@/app/api/modules/billing/billing-payments.service"
import { BillingRepository } from "@/app/api/modules/billing/billing.repository"
import { billingContext, paymentViews } from "@/app/api/modules/billing/billing.service"
import { billingErrorResponse, forbidden, readBody } from "../_shared"

// GET /api/billing/payments?queue=1 — the manual match queue (unmatched bank payments with
// suggestions); without queue: the latest payments.
export async function GET(req: NextRequest) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "view"))) return forbidden("You don't have permission to view billing")
    if (req.nextUrl.searchParams.get("queue") === "1") return NextResponse.json(await BillingPaymentsService.queue(session.tenant_id))
    const payments = await BillingRepository.payments(session.tenant_id, { limit: 300 })
    return NextResponse.json(await paymentViews(session.tenant_id, payments, await billingContext(session.tenant_id)))
  } catch (e) {
    return billingErrorResponse(e, "Failed to load payments")
  }
}

// POST /api/billing/payments — record a payment by hand (on an invoice or as a family credit).
export async function POST(req: Request) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "edit"))) return forbidden()
    const p = await BillingPaymentsService.recordManual({ tenantId: session.tenant_id, userId: session.sub }, await readBody(req))
    logActivity(session, "added", "Payment", undefined, { id: p.id }, { metadata: { amount_minor: p.amount_minor, billing_id: p.billing_id } })
    return NextResponse.json(p, { status: 201 })
  } catch (e) {
    return billingErrorResponse(e, "Failed to record the payment")
  }
}
