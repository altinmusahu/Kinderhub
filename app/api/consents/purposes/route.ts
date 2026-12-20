import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { can } from "@/lib/permissions/can"
import { ConsentService } from "@/app/api/modules/kid_consents/kid_consents.service"
import { purposeSchema } from "@/app/api/modules/kid_consents/kid_consents.validation"
import { errorResponse, forbidden, jsonBody } from "@/app/api/children/_shared"

export async function PUT(req: Request) {
  try {
    const session = await getTenant()
    if (!(await can(session, "settings", "edit"))) return forbidden("You cannot change consent wording.")
    const purpose = purposeSchema.parse(await jsonBody(req))
    const id = await ConsentService.revise(session.tenant_id, session.sub, purpose)
    await logActivity(session, "updated", "Setting", "Consent wording", { id }, { metadata: { purpose: purpose.key } })
    return NextResponse.json({ ok: true })
  } catch (e) { return errorResponse(e) }
}
