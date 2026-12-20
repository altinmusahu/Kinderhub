import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { BillingRunService } from "@/app/api/modules/billing/billing-run.service"
import { runConfirmSchema } from "@/app/api/modules/billing/billing.validation"
import { billingErrorResponse, forbidden, readBody } from "../../_shared"

// POST /api/billing/run/confirm { month, family_ids } — creates the drafts (recomputed, not trusted from the client).
export async function POST(req: Request) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "edit"))) return forbidden()
    const { month, family_ids } = runConfirmSchema.parse(await readBody(req))
    const out = await BillingRunService.confirm({ tenantId: session.tenant_id, userId: session.sub }, month, family_ids)
    logActivity(session, "generated", "Billing run", month, { id: null }, { metadata: { month, created: out.created.length, skipped: out.skipped.length } })
    return NextResponse.json(out)
  } catch (e) {
    return billingErrorResponse(e, "Failed to create the invoices")
  }
}
