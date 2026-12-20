import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { BillingRunService } from "@/app/api/modules/billing/billing-run.service"
import { issueBatchSchema } from "@/app/api/modules/billing/billing.validation"
import { billingErrorResponse, forbidden, readBody } from "../../_shared"

export const maxDuration = 60

// POST /api/billing/run/issue { ids ≤ 25 } — issues drafts in a batch (the UI sends batches).
export async function POST(req: Request) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "edit"))) return forbidden()
    const { ids } = issueBatchSchema.parse(await readBody(req))
    const out = await BillingRunService.issueMany({ tenantId: session.tenant_id, userId: session.sub }, ids)
    for (const i of out.issued) logActivity(session, "updated", "Invoice", i.invoice_number ?? undefined, { id: i.id }, { action: "issued" })
    return NextResponse.json(out)
  } catch (e) {
    return billingErrorResponse(e, "Failed to issue the invoices")
  }
}
