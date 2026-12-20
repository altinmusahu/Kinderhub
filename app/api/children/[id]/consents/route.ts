import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { can } from "@/lib/permissions/can"
import { ConsentService } from "@/app/api/modules/kid_consents/kid_consents.service"
import { staffConsentSchema } from "@/app/api/modules/kid_consents/kid_consents.validation"
import { canEditKidCare, canViewKid } from "@/lib/permissions/kid-access"
import { errorResponse, forbidden, jsonBody, loadKid, notFound } from "../../_shared"

type Params = { params: Promise<{ id: string }> }

export async function GET(_req: Request, { params }: Params) {
  try {
    const session = await getTenant()
    const kid = await loadKid(session.tenant_id, (await params).id)
    if (!kid) return notFound()
    if (!(await canViewKid(session, kid))) return forbidden("You cannot view this child.")
    const [profile, canEdit, canConfigure, canUpload, canViewDocuments] = await Promise.all([
      ConsentService.profile(session.tenant_id, kid.id, kid.family_id),
      canEditKidCare(session, kid), can(session, "settings", "edit"),
      can(session, "documents", "edit", { kid_id: kid.id }), can(session, "documents", "view", { kid_id: kid.id }),
    ])
    return NextResponse.json({ ...profile, canEdit, canConfigure, canUpload, canViewDocuments })
  } catch (e) { return errorResponse(e) }
}

export async function POST(req: Request, { params }: Params) {
  try {
    const session = await getTenant()
    const kid = await loadKid(session.tenant_id, (await params).id)
    if (!kid) return notFound()
    if (!(await canEditKidCare(session, kid))) return forbidden("You cannot manage consents for this child.")
    const d = staffConsentSchema.parse(await jsonBody(req))
    if (d.action === "paper" && d.document_id && !(await can(session, "documents", "edit", { kid_id: kid.id }))) {
      return forbidden("You cannot attach a document.")
    }
    const result = await ConsentService.staffAction(session.tenant_id, kid, d)
    await logActivity(session, d.action === "link" ? "generated" : "added", "Child consent", undefined,
      { id: kid.id }, { action: d.action === "link" ? "consent_link" : "paper_consent" })
    return NextResponse.json(result, { status: 201, headers: { "Cache-Control": "no-store" } })
  } catch (e) { return errorResponse(e) }
}
