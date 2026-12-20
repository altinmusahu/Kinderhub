import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { BillingService } from "@/app/api/modules/billing/billing.service"
import { billingErrorResponse, forbidden } from "@/app/api/billing/_shared"

// GET /api/families/:id/billing — the family's invoices, payments and balance.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "view"))) return forbidden("You don't have permission to view billing")
    return NextResponse.json(await BillingService.forFamily(session.tenant_id, (await params).id))
  } catch (e) {
    return billingErrorResponse(e, "Failed to load billing")
  }
}
