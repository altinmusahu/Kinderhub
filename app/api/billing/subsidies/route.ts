import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { SubsidiesService } from "@/app/api/modules/subsidies/subsidies.service"
import { SUBSIDY_STATUSES } from "@/lib/billing/subsidy"
import { billingErrorResponse, forbidden } from "../_shared"

// GET /api/billing/subsidies?status=pending,approved — all children's decisions, with care-% warnings.
export async function GET(req: NextRequest) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "view"))) return forbidden("You don't have permission to view billing")
    const status = (req.nextUrl.searchParams.get("status") ?? "").split(",").filter((s) => (SUBSIDY_STATUSES as readonly string[]).includes(s))
    return NextResponse.json(await SubsidiesService.list(session.tenant_id, status.length ? status : undefined))
  } catch (e) {
    return billingErrorResponse(e, "Failed to load subsidies")
  }
}
