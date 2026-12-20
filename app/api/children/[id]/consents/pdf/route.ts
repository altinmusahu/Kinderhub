import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { familyLanguage } from "@/lib/i18n"
import { renderConsentPdf } from "@/lib/consent-pdf"
import { pdfResponse, requestedLanguage } from "@/lib/pdf-response"
import { canViewKid } from "@/lib/permissions/kid-access"
import { ConsentService } from "@/app/api/modules/kid_consents/kid_consents.service"
import { errorResponse, forbidden, loadKid, notFound } from "../../../_shared"

type Params = { params: Promise<{ id: string }> }

// GET /api/children/:id/consents/pdf?lang=de|fr|it|en&blank=1 — the child's consent decisions,
// or (blank=1) a consent form to sign. Same access as GET /consents. Default language: the family's.
export async function GET(req: Request, { params }: Params) {
  try {
    const session = await getTenant()
    const kid = await loadKid(session.tenant_id, (await params).id)
    if (!kid) return notFound()
    if (!(await canViewKid(session, kid))) return forbidden("You cannot view this child.")
    const blank = new URL(req.url).searchParams.get("blank") === "1"
    const [lang, sheet, tenant] = await Promise.all([
      requestedLanguage(req.url) ?? familyLanguage(session.tenant_id, kid.family_id),
      ConsentService.sheet(session.tenant_id, kid.id, kid.family_id),
      supabaseAdmin.from("tenants").select("name").eq("id", session.tenant_id).maybeSingle(),
    ])
    const child = [kid.firstname, kid.lastname].filter(Boolean).join(" ")
    const pdf = await renderConsentPdf({ org: tenant.data?.name ?? "Kita", child, guardians: sheet.guardians, rows: sheet.rows, blank }, lang)
    await logActivity(session, "exported", "Child consent", child, { id: kid.id })
    return pdfResponse(pdf, `${blank ? "consent-form" : "consents"}-${lang}.pdf`)
  } catch (e) { return errorResponse(e) }
}
