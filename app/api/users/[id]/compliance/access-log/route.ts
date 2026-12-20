import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { StaffComplianceService } from "@/app/api/modules/staff_compliance/staff_compliance.service"
import { complianceErrorResponse, forbidden } from "@/app/api/staff-compliance/_shared"

type Params = { params: Promise<{ id: string }> }

// GET /api/users/:id/compliance/access-log — who viewed / changed this person's checks (staff_checks full).
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    if (!(await can(session, "staff_checks", "full"))) return forbidden("Only full Staff checks access shows the access log")
    const { id } = await params
    return NextResponse.json(await StaffComplianceService.accessLog({ tenantId: session.tenant_id, userId: session.sub }, id))
  } catch (e) {
    return complianceErrorResponse(e, "Failed to load the access log")
  }
}
