import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { BillingPaymentsService } from "@/app/api/modules/billing/billing-payments.service"
import { billingErrorResponse, forbidden, readBody } from "../../_shared"

type Ctx = { params: Promise<{ id: string }> }

// PATCH /api/billing/payments/:id { billing_id | family_id | both null } — manual match / unmatch.
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "edit"))) return forbidden()
    const p = await BillingPaymentsService.match({ tenantId: session.tenant_id, userId: session.sub }, (await params).id, await readBody(req))
    logActivity(session, "updated", "Payment", undefined, { id: p.id }, { action: "matched", metadata: { billing_id: p.billing_id, family_id: p.family_id } })
    return NextResponse.json(p)
  } catch (e) {
    return billingErrorResponse(e, "Failed to match the payment")
  }
}

// DELETE /api/billing/payments/:id — manual payments only.
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "full"))) return forbidden("Only billing managers can delete payments")
    const p = await BillingPaymentsService.delete({ tenantId: session.tenant_id, userId: session.sub }, (await params).id)
    logActivity(session, "deleted", "Payment", undefined, { id: p.id }, { metadata: { amount_minor: p.amount_minor } })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return billingErrorResponse(e, "Failed to delete the payment")
  }
}
