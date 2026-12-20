import { NextRequest } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { familyLanguage } from "@/lib/i18n"
import { renderIncidentPdf } from "@/lib/incidents/pdf"
import { pdfResponse, requestedLanguage } from "@/lib/pdf-response"
import { IncidentNotFoundError, IncidentsService } from "@/app/api/modules/incidents/incidents.service"
import { kidIncidentPerms } from "@/app/api/modules/incidents/incidents.access"
import { incidentErrorResponse } from "@/app/api/classes/[id]/incidents/_shared"
import { loadKid, notFound } from "../../../../_shared"

type Params = { params: Promise<{ id: string; incidentId: string }> }

// GET /api/children/:id/incidents/:incidentId/pdf?lang=de|fr|it|en — the incident report as a PDF.
// Access, the health-detail gate and the sensitive-data "export" log all come from getReport.
// Default language: the family's (a parent's preferred language, else the organisation's default).
export async function GET(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id, incidentId } = await params
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    const { incident } = await IncidentsService.getReport({ tenantId: session.tenant_id, userId: session.sub }, incidentId, kidIncidentPerms(session, kid))
    if (incident.kid_id !== kid.id) throw new IncidentNotFoundError()
    const [lang, tenant, cls] = await Promise.all([
      requestedLanguage(req.url) ?? familyLanguage(session.tenant_id, kid.family_id),
      supabaseAdmin.from("tenants").select("name").eq("id", session.tenant_id).maybeSingle(),
      incident.class_id
        ? supabaseAdmin.from("classes").select("name").eq("tenant_id", session.tenant_id).eq("id", incident.class_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ])
    const pdf = await renderIncidentPdf({ incident, org: tenant.data?.name ?? "Kita", className: cls.data?.name ?? null }, lang)
    await logActivity(session, "exported", "Incident", incident.kid_name ?? undefined, { id: incident.id })
    return pdfResponse(pdf, `incident-${incident.occurred_at.slice(0, 10)}-${lang}.pdf`)
  } catch (e) {
    return incidentErrorResponse(e, "Failed to create the PDF")
  }
}
