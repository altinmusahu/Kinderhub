import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { ContractsService } from "@/app/api/modules/contracts/contracts.service"
import { enrollmentErrorResponse, forbidden } from "@/app/api/enrollment/_shared"

type Params = { params: Promise<{ id: string }> }

// POST /api/contracts/:id/void — voids an unsigned contract and removes its planned booking.
// Open signing links stop working (the contract is no longer signable).
export async function POST(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    if (!(await can(session, "enrollment", "edit"))) return forbidden()
    const { id } = await params
    const contract = await ContractsService.void({ tenantId: session.tenant_id, userId: session.sub }, id)
    const name = `${contract.kid_firstname ?? ""} ${contract.kid_lastname ?? ""}`.trim() || undefined
    logActivity(session, "updated", "Contract", name, { id: contract.kid_id },
      { action: "voided", metadata: { contract_id: id, contract_number: contract.contract_number } })
    return NextResponse.json(contract)
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to void contract")
  }
}
