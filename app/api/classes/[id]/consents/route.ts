import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { can } from "@/lib/permissions/can"
import { ConsentService } from "@/app/api/modules/kid_consents/kid_consents.service"
import { errorResponse, forbidden } from "@/app/api/children/_shared"

type Params = { params: Promise<{ id: string }> }

export async function GET(req: Request, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    if (!(await can(session, "classes", "view", id))) return forbidden("You cannot view this class.")
    const canShare = await can(session, "hub", "edit", id)
    const mode = new URL(req.url).searchParams.get("mode")
    const headers = { "Cache-Control": "private, no-store" }
    if (mode === "contacts") {
      if (!canShare) return forbidden("You cannot share contacts for this class.")
      const contacts = await ConsentService.contacts(session.tenant_id, id, family => can(session, "families", "view", family))
      await logActivity(session, "exported", "Class", undefined, { id }, { action: "parent_contacts" })
      return NextResponse.json(contacts, { headers })
    }
    const matrix = await ConsentService.matrix(session.tenant_id, id)
    if (mode === "print") await logActivity(session, "exported", "Class", undefined, { id }, { action: "consent_report" })
    return NextResponse.json({ ...matrix, canShare }, { headers })
  } catch (e) { return errorResponse(e) }
}
