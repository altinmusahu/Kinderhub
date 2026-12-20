import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { BillingService } from "@/app/api/modules/billing/billing.service"
import { billingErrorResponse, forbidden } from "../../../_shared"

// POST /api/billing/invoices/:id/issue — next gap-free number, QR reference, PDF.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "edit"))) return forbidden()
    const inv = await BillingService.issue({ tenantId: session.tenant_id, userId: session.sub }, (await params).id)
    logActivity(session, "updated", "Invoice", inv.invoice_number ?? undefined, { id: inv.id }, { action: "issued", metadata: { total_minor: inv.total_minor } })
    return NextResponse.json(inv)
  } catch (e) {
    return billingErrorResponse(e, "Failed to issue the invoice")
  }
}
