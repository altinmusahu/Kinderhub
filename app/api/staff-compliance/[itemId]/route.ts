import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { StaffComplianceService } from "@/app/api/modules/staff_compliance/staff_compliance.service"
import { complianceErrorResponse, forbidden, readBody } from "../_shared"

type Params = { params: Promise<{ itemId: string }> }

// PATCH /api/staff-compliance/:itemId — edit a check, or { verified: true } to mark it verified.
// Activities name only the staff member (no type, no result).
export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    if (!(await can(session, "staff_checks", "edit"))) return forbidden()
    const { itemId } = await params
    const { item, staff } = await StaffComplianceService.update({ tenantId: session.tenant_id, userId: session.sub }, itemId, await readBody(req))
    logActivity(session, "updated", "Staff check", staff.name, { id: staff.id }, { metadata: { check_id: item.id } })
    return NextResponse.json(item)
  } catch (e) {
    return complianceErrorResponse(e, "Failed to save the check")
  }
}

// DELETE — removes a check entered by mistake, with its files (renewals are added as new checks).
export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    if (!(await can(session, "staff_checks", "full"))) return forbidden("You don't have permission to delete staff checks")
    const { itemId } = await params
    const { item, staff } = await StaffComplianceService.delete({ tenantId: session.tenant_id, userId: session.sub }, itemId)
    logActivity(session, "deleted", "Staff check", staff.name, { id: staff.id }, { metadata: { check_id: item.id } })
    return NextResponse.json({ success: true })
  } catch (e) {
    return complianceErrorResponse(e, "Failed to delete the check")
  }
}
