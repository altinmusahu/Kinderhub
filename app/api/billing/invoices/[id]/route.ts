import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { BillingService } from "@/app/api/modules/billing/billing.service"
import { billingErrorResponse, forbidden, readBody } from "../../_shared"

type Ctx = { params: Promise<{ id: string }> }

// GET /api/billing/invoices/:id — invoice with lines and payments.
export async function GET(_req: Request, { params }: Ctx) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "view"))) return forbidden("You don't have permission to view billing")
    return NextResponse.json(await BillingService.get(session.tenant_id, (await params).id))
  } catch (e) {
    return billingErrorResponse(e, "Failed to load the invoice")
  }
}

// PATCH /api/billing/invoices/:id — drafts only (lines, period, due date).
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "edit"))) return forbidden()
    const inv = await BillingService.updateDraft({ tenantId: session.tenant_id, userId: session.sub }, (await params).id, await readBody(req))
    logActivity(session, "updated", "Invoice", "Draft invoice", { id: inv.id }, { metadata: { total_minor: inv.total_minor } })
    return NextResponse.json(inv)
  } catch (e) {
    return billingErrorResponse(e, "Failed to save the invoice")
  }
}

// DELETE /api/billing/invoices/:id — drafts only (issued invoices are voided, never deleted).
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "edit"))) return forbidden()
    const inv = await BillingService.deleteDraft({ tenantId: session.tenant_id, userId: session.sub }, (await params).id)
    logActivity(session, "deleted", "Invoice", "Draft invoice", { id: inv.id })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return billingErrorResponse(e, "Failed to delete the invoice")
  }
}
