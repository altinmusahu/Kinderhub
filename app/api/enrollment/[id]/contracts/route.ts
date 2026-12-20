import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { WaitlistService } from "@/app/api/modules/waitlist/waitlist.service"
import { ContractsService } from "@/app/api/modules/contracts/contracts.service"
import { enrollmentErrorResponse, forbidden } from "../../_shared"

type Params = { params: Promise<{ id: string }> }

// GET /api/enrollment/:id/contracts — the child's contracts with who has signed.
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    if (!(await can(session, "enrollment", "view"))) return forbidden("You don't have permission to view enrollment")
    const { id } = await params
    const entry = await WaitlistService.get(session.tenant_id, id)
    return NextResponse.json(await ContractsService.listForKid(session.tenant_id, entry.kid_id))
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to load contracts")
  }
}
