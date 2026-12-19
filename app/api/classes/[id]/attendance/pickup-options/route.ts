import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { KidCareService } from "@/app/api/modules/kid_care/kid_care.service"
import { errorResponse, loadKid } from "@/app/api/children/_shared"

type Params = { params: Promise<{ id: string }> }

// GET ?kid_id=… — who may collect this child today (guardians + valid authorised pickups, with
// photos) and any pickup restrictions, for the check-out step of Take attendance.
export async function GET(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    if (!(await can(session, "attendance", "view", id))) {
      return NextResponse.json({ error: "You don't have permission to view attendance for this class" }, { status: 403 })
    }
    const kidId = req.nextUrl.searchParams.get("kid_id") ?? ""
    const kid = await loadKid(session.tenant_id, kidId)
    if (!kid || kid.class_id !== id) return NextResponse.json({ error: "Child not found in this class" }, { status: 404 })

    const result = await KidCareService.getPickupOptions(session.tenant_id, kid)
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    return errorResponse(e, "Failed to load pickup options")
  }
}
