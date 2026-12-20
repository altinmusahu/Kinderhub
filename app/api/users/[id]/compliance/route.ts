import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { StaffComplianceService } from "@/app/api/modules/staff_compliance/staff_compliance.service"
import { complianceErrorResponse, forbidden, readBody } from "@/app/api/staff-compliance/_shared"

type Params = { params: Promise<{ id: string }> }

// GET /api/users/:id/compliance — the staff member's checks (Compliance tab). Logged (D6).
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    if (!(await can(session, "staff_checks", "view"))) return forbidden()
    const { id } = await params
    return NextResponse.json(await StaffComplianceService.forStaff({ tenantId: session.tenant_id, userId: session.sub }, id))
  } catch (e) {
    return complianceErrorResponse(e, "Failed to load the checks")
  }
}

// POST — record a check: { type, title?, issued_on, expires_on?, verified?, result?, notes? }.
// Criminal-record types: result required, no notes, no file; recorded as checked by the current user.
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    if (!(await can(session, "staff_checks", "edit"))) return forbidden()
    const { id } = await params
    const { item, staff } = await StaffComplianceService.create({ tenantId: session.tenant_id, userId: session.sub }, id, await readBody(req))
    logActivity(session, "added", "Staff check", staff.name, { id: staff.id }, { metadata: { check_id: item.id } })
    return NextResponse.json(item, { status: 201 })
  } catch (e) {
    return complianceErrorResponse(e, "Failed to save the check")
  }
}
