import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { ContractsService } from "@/app/api/modules/contracts/contracts.service"
import { canViewContracts } from "../../_access"

type Params = { params: Promise<{ id: string }> }

// Returns a 7-day signed URL for the contract PDF stored in the "contracts" bucket
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { tenant_id } = session
    if (!(await canViewContracts(session))) return NextResponse.json({ error: "You don't have permission to view contracts" }, { status: 403 })
    const { id } = await params
    const url = await ContractsService.getSignedPdfUrl(id, tenant_id)
    return NextResponse.json({ url })
  } catch (e) {
    const status = e instanceof Error && e.message === "Unauthorized" ? 401
      : e instanceof Error && e.message === "Contract not found" ? 404 : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status })
  }
}
