import Link from "next/link"
import { cookies } from "next/headers"
import { notFound, redirect } from "next/navigation"
import { verifyToken, cookieName } from "@/lib/auth"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { IncidentsService, IncidentForbiddenError, IncidentNotFoundError } from "@/app/api/modules/incidents/incidents.service"
import { kidIncidentPerms } from "@/app/api/modules/incidents/incidents.access"
import { INCIDENT_TYPE_LABELS, NOTIFIED_METHOD_LABELS, SEVERITY_LABELS, STATUS_LABELS } from "@/app/api/modules/incidents/incidents.types"
import { AccessDenied } from "@/app/components/dashboard/AccessDenied"
import MobileMenuButton from "@/app/components/dashboard/MobileMenuButton"
import { formatDate } from "@/components/ui/helper"
import { PdfDownload } from "@/app/components/PdfDownload"
import { PrintButton } from "@/app/dashboard/classes/[id]/allergy-sheet/PrintButton"
import { formatDateTimeDMY } from "../components/format"

export const dynamic = "force-dynamic"

const label = { fontSize: 10.5, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)", textTransform: "uppercase", letterSpacing: ".06em" } as const

function Row({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <span style={label}>{name}</span>
      <span style={{ fontSize: 13, color: "var(--kh-ink-900)", whiteSpace: "pre-wrap" }}>{children || "—"}</span>
    </div>
  )
}

// Printable incident report ("Print" → Save as PDF). Opening it with health details shown logs
// one sensitive_data_access_log 'export' row (it is made to leave the system on paper).
export default async function IncidentReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const store = await cookies()
  const token = store.get(cookieName())?.value ?? null
  if (!token) redirect("/login")
  const session = await verifyToken(token)
  if (!session) redirect("/login")

  // The child (tenant-scoped) is needed for per-child permission checks.
  const { data: ref } = await supabaseAdmin.from("incidents").select("kid_id").eq("tenant_id", session.tenant_id).eq("id", id).maybeSingle()
  if (!ref) return notFound()
  const { data: kid } = await supabaseAdmin.from("kids").select("id, family_id, class_id").eq("tenant_id", session.tenant_id).eq("id", ref.kid_id).maybeSingle()
  if (!kid) return notFound()

  let report
  try {
    report = await IncidentsService.getReport({ tenantId: session.tenant_id, userId: session.sub }, id, kidIncidentPerms(session, kid))
  } catch (e) {
    if (e instanceof IncidentNotFoundError) return notFound()
    if (e instanceof IncidentForbiddenError) return <AccessDenied />
    throw e
  }
  const { incident: i, attachments } = report
  const { data: tenant } = await supabaseAdmin.from("tenants").select("name").eq("id", session.tenant_id).maybeSingle()

  return (
    <div className="kh-page">
      <header className="kh-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <MobileMenuButton />
          <nav className="kh-breadcrumb">
            {i.class_id
              ? <Link href={`/dashboard/classes/${i.class_id}?tab=Incidents`} className="kh-breadcrumb-parent" style={{ textDecoration: "none" }}>Incidents</Link>
              : <Link href={`/dashboard/kids/${i.kid_id}?tab=Incidents`} className="kh-breadcrumb-parent" style={{ textDecoration: "none" }}>Incidents</Link>}
            <span className="kh-breadcrumb-sep">/</span>
            <span className="kh-breadcrumb-current">Report</span>
          </nav>
        </div>
        <div className="kh-topbar-right" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <PdfDownload href={`/api/children/${i.kid_id}/incidents/${i.id}/pdf`} />
          <PrintButton />
        </div>
      </header>

      <div className="kh-content">
        <div className="kh-card kh-print-area" style={{ padding: "20px 22px", maxWidth: 820, display: "flex", flexDirection: "column", gap: 18 }}>
          <div>
            <h1 className="kh-h1" style={{ fontSize: 26 }}>Incident report — {i.kid_name}</h1>
            <div className="kh-sub">{tenant?.name ?? ""} · printed {formatDate(new Date())}{i.is_health ? " · confidential health information" : ""}</div>
          </div>

          <div className="kh-field-grid">
            <Row name="Child">{i.kid_name}</Row>
            <Row name="Status">{STATUS_LABELS[i.status]}</Row>
            <Row name="Occurred">{formatDateTimeDMY(i.occurred_at)}</Row>
            <Row name="Where">{i.location_text}</Row>
            <Row name="Type">{INCIDENT_TYPE_LABELS[i.incident_type]}</Row>
            <Row name="Severity">{SEVERITY_LABELS[i.severity]}</Row>
          </div>

          {i.details_hidden ? (
            <p style={{ margin: 0, fontSize: 13, color: "var(--kh-ink-500)" }}>Health details are only visible with the Incident health details permission.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <Row name="What happened">{i.description}</Row>
              <Row name="First aid given">{i.first_aid_given}</Row>
              <Row name="Other action taken">{i.action_taken}</Row>
              {i.follow_up_needed && <Row name="Follow-up">{i.follow_up_notes || "Needed"}</Row>}
            </div>
          )}
          <Row name="Witnesses">{i.witnesses_text}</Row>

          <div className="kh-field-grid">
            <Row name="Reported by">{`${i.reported_by_name ?? "—"} · ${formatDateTimeDMY(i.created_at)}`}</Row>
            <Row name="Reviewed by">{i.reviewed_at ? `${i.reviewed_by_name ?? "—"} · ${formatDateTimeDMY(i.reviewed_at)}` : ""}</Row>
            <Row name="Parent notified">{i.notified_at ? `${formatDateTimeDMY(i.notified_at)}${i.notified_method ? ` · ${NOTIFIED_METHOD_LABELS[i.notified_method]}` : ""}` : ""}</Row>
            <Row name="Acknowledged">{i.parent_ack_at ? `${i.parent_ack_by_name ?? "Parent"} · ${formatDateTimeDMY(i.parent_ack_at)}` : ""}</Row>
          </div>
          {!i.details_hidden && i.parent_ack_comment && <Row name="Parent's comment">{i.parent_ack_comment}</Row>}

          {attachments.length > 0 && (
            <div>
              <span style={label}>Attachments</span>
              <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 13 }}>
                {attachments.map((a) => <li key={a.id}>{a.url ? <a href={a.url} target="_blank" rel="noreferrer">{a.name}</a> : a.name}</li>)}
              </ul>
            </div>
          )}

          <div className="kh-field-grid" style={{ marginTop: 24 }}>
            {["Staff signature", "Parent signature"].map((s) => (
              <div key={s} style={{ borderTop: "1px solid var(--kh-ink-300)", paddingTop: 6, fontSize: 11.5, color: "var(--kh-ink-500)" }}>{s} · date</div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
