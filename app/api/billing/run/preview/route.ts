import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { BillingRunService } from "@/app/api/modules/billing/billing-run.service"
import { runPreviewSchema } from "@/app/api/modules/billing/billing.validation"
import { billingErrorResponse, forbidden, readBody } from "../../_shared"

// POST /api/billing/run/preview { month: "YYYY-MM" } — computes the month's invoices; writes nothing.
export async function POST(req: Request) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "edit"))) return forbidden()
    const { month } = runPreviewSchema.parse(await readBody(req))
    return NextResponse.json(await BillingRunService.preview(session.tenant_id, month))
  } catch (e) {
    return billingErrorResponse(e, "Failed to compute the run")
  }
}
