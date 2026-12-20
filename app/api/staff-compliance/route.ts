import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { StaffComplianceService } from "@/app/api/modules/staff_compliance/staff_compliance.service"
import { complianceErrorResponse, forbidden } from "./_shared"

// GET /api/staff-compliance — team overview: missing / expiring / expired / not verified checks.
// Sensitive (staff_checks, D6): the access is logged before anything is returned.
export async function GET() {
  try {
    const session = await getTenant()
    if (!(await can(session, "staff_checks", "view"))) return forbidden()
    return NextResponse.json(await StaffComplianceService.overview({ tenantId: session.tenant_id, userId: session.sub }))
  } catch (e) {
    return complianceErrorResponse(e, "Failed to load staff checks")
  }
}
