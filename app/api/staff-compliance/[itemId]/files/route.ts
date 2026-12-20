import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { StaffComplianceService, StaffCheckInvalidError } from "@/app/api/modules/staff_compliance/staff_compliance.service"
import { complianceErrorResponse, forbidden } from "../../_shared"

type Params = { params: Promise<{ itemId: string }> }

// POST (multipart, field "file") — attach a certificate. 400 for criminal-record extracts: those are never stored.
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    if (!(await can(session, "staff_checks", "edit"))) return forbidden()
    const { itemId } = await params
    const file = (await req.formData().catch(() => null))?.get("file")
    if (!(file instanceof File)) throw new StaffCheckInvalidError("No file provided")
    const { file: saved, staff } = await StaffComplianceService.addFile({ tenantId: session.tenant_id, userId: session.sub }, itemId, file)
    logActivity(session, "added", "Staff check", staff.name, { id: staff.id }, { metadata: { check_id: itemId, document_id: saved.id } })
    return NextResponse.json(saved, { status: 201 })
  } catch (e) {
    return complianceErrorResponse(e, "Failed to attach the file")
  }
}
