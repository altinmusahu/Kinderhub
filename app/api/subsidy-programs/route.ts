import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { SubsidiesService } from "@/app/api/modules/subsidies/subsidies.service"
import { billingErrorResponse, forbidden, readBody } from "../billing/_shared"

// GET /api/subsidy-programs — subsidy programmes (payers of subsidy invoices).
export async function GET() {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "view"))) return forbidden("You don't have permission to view billing")
    return NextResponse.json(await SubsidiesService.programs(session.tenant_id))
  } catch (e) {
    return billingErrorResponse(e, "Failed to load programmes")
  }
}

// POST /api/subsidy-programs — billing managers.
export async function POST(req: Request) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "full"))) return forbidden("Only billing managers can change subsidy programmes")
    const p = await SubsidiesService.saveProgram({ tenantId: session.tenant_id, userId: session.sub }, null, await readBody(req))
    logActivity(session, "added", "Subsidy programme", p.name, { id: p.id })
    return NextResponse.json(p, { status: 201 })
  } catch (e) {
    return billingErrorResponse(e, "Failed to save the programme")
  }
}
