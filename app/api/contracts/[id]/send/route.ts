import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { ContractsService } from "@/app/api/modules/contracts/contracts.service"
import { enrollmentErrorResponse, forbidden } from "@/app/api/enrollment/_shared"

type Params = { params: Promise<{ id: string }> }

// POST /api/contracts/:id/send — (re)sends signing links to every guardian who hasn't signed.
// Returns the links (to copy when a guardian has no email) and a capacity warning, if any.
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    if (!(await can(session, "enrollment", "edit"))) return forbidden()
    const { id } = await params
    const { contract, result } = await ContractsService.send({ tenantId: session.tenant_id, userId: session.sub }, id, req.nextUrl.origin)
    const name = `${contract.kid_firstname ?? ""} ${contract.kid_lastname ?? ""}`.trim() || undefined
    logActivity(session, "updated", "Contract", name, { id: contract.kid_id },
      { action: "sent", metadata: { contract_id: id, contract_number: contract.contract_number, links: result.links.length, emailed: result.links.filter((l) => l.emailed).length } })
    return NextResponse.json({ contract, ...result })
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to send contract")
  }
}
