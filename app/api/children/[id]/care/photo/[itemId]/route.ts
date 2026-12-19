import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { canEditKidCare } from "@/lib/permissions/kid-access"
import { KidCareService } from "@/app/api/modules/kid_care/kid_care.service"
import { errorResponse, forbidden, loadKid, notFound } from "../../../../_shared"

type Params = { params: Promise<{ id: string; itemId: string }> }

// Photo of an authorised pickup person (private bucket; returned as a short-lived signed URL).
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id, itemId } = await params
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    if (!(await canEditKidCare(session, kid))) return forbidden("You don't have permission to edit this child's pickup information")

    const file = (await req.formData()).get("file")
    if (!(file instanceof File)) return NextResponse.json({ error: "No photo provided" }, { status: 400 })
    const row = await KidCareService.setPhoto(session.tenant_id, kid, itemId, file)
    logActivity(session, "updated", "Authorised pickup", row.name, { id: kid.id })
    return NextResponse.json(row)
  } catch (e) {
    return errorResponse(e, "Failed to upload photo")
  }
}
