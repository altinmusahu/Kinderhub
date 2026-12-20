import Link from "next/link"
import { cookies } from "next/headers"
import { notFound, redirect } from "next/navigation"
import { verifyToken, cookieName } from "@/lib/auth"
import { ClassesService } from "@/app/api/modules/classes/classes.service"
import { KidHealthService } from "@/app/api/modules/kid_health/kid_health.service"
import { classHealthAccess } from "@/lib/permissions/kid-access"
import { AccessDenied } from "@/app/components/dashboard/AccessDenied"
import MobileMenuButton from "@/app/components/dashboard/MobileMenuButton"
import { AllergenChip, EpiPenMark, SeverityBadge } from "@/components/ui/HealthBadges"
import { formatDate } from "@/components/ui/helper"
import { ConsentService } from "@/app/api/modules/kid_consents/kid_consents.service"
import { consentChecks } from "@/lib/consent"
import { Avatar } from "../Avatar"
import { PrintButton } from "./PrintButton"

export const dynamic = "force-dynamic"

const cell = { padding: "9px 10px", borderBottom: "1px solid var(--kh-ink-100)", verticalAlign: "top", fontSize: 12.5 } as const
const head = { ...cell, fontSize: 10.5, fontWeight: 600, color: "var(--kh-ink-500)", textTransform: "uppercase", letterSpacing: ".05em", textAlign: "left" } as const

// Printable allergy sheet for one class. Opening it logs one sensitive_data_access_log 'export' row
// listing every child on the sheet (it is made to leave the system on paper).
export default async function AllergySheetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const store = await cookies()
  const token = store.get(cookieName())?.value ?? null
  if (!token) redirect("/login")
  const session = await verifyToken(token)
  if (!session) redirect("/login")

  let cls
  try {
    cls = await ClassesService.getById(id, session.tenant_id)
  } catch {
    return notFound()
  }
  if (!(await classHealthAccess(session, id)).view) return <AccessDenied />

  const photos = await ConsentService.matrix(session.tenant_id, id).then(consentChecks).catch(() => null)
  const entries = (await KidHealthService.getClassSummary({ tenantId: session.tenant_id, userId: session.sub }, id, "allergy_sheet"))
    .filter((e) => e.allergies.length > 0)

  return (
    <div className="kh-page">
      <header className="kh-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <MobileMenuButton />
          <nav className="kh-breadcrumb">
            <Link href="/dashboard/classes" className="kh-breadcrumb-parent" style={{ textDecoration: "none" }}>Classes</Link>
            <span className="kh-breadcrumb-sep">/</span>
            <Link href={`/dashboard/classes/${id}`} className="kh-breadcrumb-parent" style={{ textDecoration: "none" }}>{cls.name}</Link>
            <span className="kh-breadcrumb-sep">/</span>
            <span className="kh-breadcrumb-current">Allergy sheet</span>
          </nav>
        </div>
        <div className="kh-topbar-right"><PrintButton /></div>
      </header>

      <div className="kh-content">
        <div className="kh-card kh-print-area" style={{ overflow: "hidden" }}>
          <div style={{ padding: "16px 18px 10px", display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <div style={{ fontFamily: "var(--kh-font-serif)", fontSize: 22, color: "var(--kh-ink-900)" }}>Allergy sheet — {cls.name}</div>
            <div style={{ fontSize: 12, color: "var(--kh-ink-500)" }}>Printed {formatDate(new Date())} · confidential health information</div>
          </div>
          {entries.length === 0 ? (
            <div style={{ padding: "8px 18px 18px", fontSize: 13, color: "var(--kh-ink-400)" }}>No allergies recorded for this class.</div>
          ) : (
            <div className="kh-table-scroll">
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 640 }}>
                <thead>
                  <tr>
                    <th style={{ ...head, width: "22%" }}>Child</th>
                    <th style={{ ...head, width: "20%" }}>Allergen</th>
                    <th style={{ ...head, width: "13%" }}>Severity</th>
                    <th style={head}>Reaction &amp; action plan</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.flatMap((e) => e.allergies.map((a, i) => (
                    <tr key={a.id}>
                      {i === 0 && (
                        <td style={cell} rowSpan={e.allergies.length}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <Avatar noPhoto={!photos?.hasConsent(e.kid_id, "photos_internal_app")} name={`${e.firstname} ${e.lastname}`} size={30} />
                            <span style={{ fontWeight: 600 }}>{e.firstname} {e.lastname}</span>
                          </div>
                        </td>
                      )}
                      <td style={cell}>
                        <div style={{ fontWeight: 500 }}>{a.allergen}</div>
                        <div style={{ marginTop: 4, display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <AllergenChip category={a.allergen_category} active={false} />
                          {a.has_epipen && <EpiPenMark />}
                        </div>
                      </td>
                      <td style={cell}><SeverityBadge severity={a.severity} /></td>
                      <td style={cell}>
                        {a.reaction && <div><strong>Reaction:</strong> {a.reaction}</div>}
                        {a.action_plan && <div style={{ marginTop: a.reaction ? 4 : 0 }}><strong>Action:</strong> {a.action_plan}</div>}
                        {!a.reaction && !a.action_plan && <span style={{ color: "var(--kh-ink-400)" }}>—</span>}
                      </td>
                    </tr>
                  )))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
