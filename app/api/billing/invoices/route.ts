import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { BillingService } from "@/app/api/modules/billing/billing.service"
import { invoiceListQuerySchema } from "@/app/api/modules/billing/billing.validation"
import { billingErrorResponse, forbidden, readBody } from "../_shared"

// GET /api/billing/invoices?status=issued,overdue&family_id=&limit= — invoice list.
export async function GET(req: NextRequest) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "view"))) return forbidden("You don't have permission to view billing")
    const q = invoiceListQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams))
    return NextResponse.json(await BillingService.list(session.tenant_id, { status: q.status, familyId: q.family_id, limit: q.limit }))
  } catch (e) {
    return billingErrorResponse(e, "Failed to load invoices")
  }
}

// POST /api/billing/invoices — manual draft (extras, corrections, subsidy programme).
export async function POST(req: Request) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "edit"))) return forbidden()
    const inv = await BillingService.createManual({ tenantId: session.tenant_id, userId: session.sub }, await readBody(req))
    logActivity(session, "added", "Invoice", "Draft invoice", { id: inv.id }, { metadata: { total_minor: inv.total_minor, payer_type: inv.payer_type } })
    return NextResponse.json(inv, { status: 201 })
  } catch (e) {
    return billingErrorResponse(e, "Failed to create the invoice")
  }
}
