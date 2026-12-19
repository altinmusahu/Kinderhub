import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { canEditKidCare, canViewKid } from "@/lib/permissions/kid-access"
import { KidCareService } from "@/app/api/modules/kid_care/kid_care.service"
import { errorResponse, forbidden, loadKid, notFound } from "../../_shared"

type Params = { params: Promise<{ id: string }> }

// Pickup & contacts: guardians, emergency contacts, authorised pickups (signed photo URLs), restrictions.
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    if (!(await canViewKid(session, kid))) return forbidden("You don't have permission to view this child")
    const record = await KidCareService.getRecord(session.tenant_id, kid)
    return NextResponse.json({ ...record, can_edit: await canEditKidCare(session, kid) }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    return errorResponse(e, "Failed to load pickup information")
  }
}
