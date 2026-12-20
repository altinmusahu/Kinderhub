import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { ContractsService } from "@/app/api/modules/contracts/contracts.service"
import { canOverrideAgeFor, enrollmentErrorResponse, forbidden, readBody } from "../../_shared"

type Params = { params: Promise<{ id: string }> }

// POST /api/enrollment/:id/contract — offer: books the days as a planned booking and creates a
// draft contract from a template. Body: enrollmentContractSchema. 409 CLASS_FULL / AGE_OUT_OF_RANGE.
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    if (!(await can(session, "enrollment", "edit"))) return forbidden()
    const { id } = await params
    const body = await readBody(req)
    const classId = (body as { class_id?: unknown })?.class_id
    const canOverrideAge = await canOverrideAgeFor(session, typeof classId === "string" ? classId : null)
    const { contract, bookingId } = await ContractsService.createForEnquiry(
      { tenantId: session.tenant_id, userId: session.sub }, id, body, canOverrideAge,
    )
    const name = `${contract.kid_firstname ?? ""} ${contract.kid_lastname ?? ""}`.trim() || undefined
    logActivity(session, "generated", "Contract", name, { id: contract.kid_id },
      { metadata: { contract_id: contract.id, contract_number: contract.contract_number, booking_id: bookingId, enquiry_id: id } })
    return NextResponse.json(contract, { status: 201 })
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to create contract")
  }
}
