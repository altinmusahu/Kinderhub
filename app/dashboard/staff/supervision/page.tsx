import Link from "next/link"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { ZodError } from "zod"
import { verifyToken, cookieName } from "@/lib/auth"
import { can, getMyPermissionLevel } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { userLanguage } from "@/lib/i18n"
import { translator } from "@/lib/app-messages"
import { APP_LANGUAGES, LANGUAGE_NAMES, formatDateL, formatDateTimeL, formatNumberL, formatPercentL, isAppLanguage, weekdayNameL } from "@/lib/locale"
import { addDays, localToday } from "@/lib/zurich-time"
import { AccessDenied } from "@/app/components/dashboard/AccessDenied"
import MobileMenuButton from "@/app/components/dashboard/MobileMenuButton"
import { FeatureVideoButton } from "@/app/components/dashboard/FeatureVideoButton"
import { PrintButton } from "@/app/dashboard/classes/[id]/allergy-sheet/PrintButton"
import { RatioRepository } from "@/app/api/modules/ratio/ratio.repository"
import { SupervisionService } from "@/app/api/modules/supervision/supervision.service"
import { SupervisionNotFoundError, type SupervisionReport } from "@/app/api/modules/supervision/supervision.types"

export const dynamic = "force-dynamic"

const DATE = /^\d{4}-\d{2}-\d{2}$/
const hours = (min: number) => Math.round(min / 6) / 10
const th: React.CSSProperties = { textAlign: "left", fontSize: 11.5, fontWeight: 600, color: "var(--kh-ink-600)", padding: "6px 8px", borderBottom: "1px solid var(--kh-border)" }
const td: React.CSSProperties = { fontSize: 12.5, padding: "6px 8px", borderBottom: "1px solid var(--kh-ink-100)", verticalAlign: "top" }
const num: React.CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }
const h2: React.CSSProperties = { fontFamily: "var(--kh-font-serif)", fontSize: 19, fontWeight: 400, color: "var(--kh-ink-900)", margin: "0 0 8px" }
const muted: React.CSSProperties = { fontSize: 11.5, color: "var(--kh-ink-500)", margin: "4px 0 0" }

/** Last full calendar month (the usual reporting period). */
function lastMonth(today: string): { from: string; to: string } {
  const first = `${today.slice(0, 7)}-01`
  const to = addDays(first, -1)
  return { from: `${to.slice(0, 7)}-01`, to }
}

export default async function SupervisionReportPage({ searchParams }: { searchParams: Promise<{ location?: string; from?: string; to?: string; lang?: string }> }) {
  const store = await cookies()
  const token = store.get(cookieName())?.value ?? null
  if (!token) redirect("/login")
  const session = await verifyToken(token)
  if (!session) redirect("/login")
  const level = await getMyPermissionLevel(session, "roster")
  if (level === "none" || level === "own_only") return <AccessDenied />

  const sp = await searchParams
  const ui = (await userLanguage(session).catch(() => null))?.language ?? "de"
  const t = translator(ui)
  const lang = sp.lang && isAppLanguage(sp.lang) ? sp.lang : ui
  const def = lastMonth(localToday())
  const from = sp.from && DATE.test(sp.from) ? sp.from : def.from
  const to = sp.to && DATE.test(sp.to) ? sp.to : def.to
  const locations = await RatioRepository.locations(session.tenant_id)
  const locationId = locations.find((l) => l.id === sp.location)?.id ?? (locations.length === 1 ? locations[0].id : undefined)

  let report: SupervisionReport | null = null
  let error: string | null = null
  if (locationId && sp.from && sp.to) {
    try {
      const [staffChecks, incidents] = await Promise.all([can(session, "staff_checks", "view"), can(session, "incidents", "view")])
      report = await SupervisionService.report({ tenantId: session.tenant_id, userId: session.sub }, { location_id: locationId, from, to, lang }, { staffChecks, incidents })
      await logActivity(session, "exported", "Supervision report", report.location.name, { id: report.location.id },
        { metadata: { from: report.from, to: report.until, staff: report.staff.length } })
    } catch (e) {
      if (e instanceof ZodError) error = e.issues[0]?.message ?? "Invalid period"
      else if (e instanceof SupervisionNotFoundError) error = e.message
      else throw e
    }
  }

  return (
    <div className="kh-page">
      <header className="kh-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <MobileMenuButton />
          <nav className="kh-breadcrumb">
            <Link href="/dashboard/staff" className="kh-breadcrumb-parent" style={{ textDecoration: "none" }}>{t("nav.staff")}</Link>
            <span className="kh-breadcrumb-sep">/</span>
            <span className="kh-breadcrumb-current">{t("supervision.title")}</span>
          </nav>
        </div>
        <div className="kh-topbar-right">
          <FeatureVideoButton slug="supervision" />
        </div>
      </header>
      <div className="kh-content">
        <form className="no-print" method="get" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11.5, color: "var(--kh-ink-600)" }}>
            {t("supervision.location")}
            <select name="location" defaultValue={locationId ?? ""} className="kh-btn" required>
              <option value="" disabled>—</option>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11.5, color: "var(--kh-ink-600)" }}>
            {t("supervision.from")}
            <input type="date" name="from" defaultValue={from} className="kh-btn" required />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11.5, color: "var(--kh-ink-600)" }}>
            {t("supervision.to")}
            <input type="date" name="to" defaultValue={to} className="kh-btn" required />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11.5, color: "var(--kh-ink-600)" }}>
            {t("supervision.language")}
            <select name="lang" defaultValue={lang} className="kh-btn">
              {APP_LANGUAGES.map((l) => <option key={l} value={l}>{LANGUAGE_NAMES[l]}</option>)}
            </select>
          </label>
          <button type="submit" className="kh-btn kh-btn--primary">{t("supervision.generate")}</button>
          {report && <span style={{ marginLeft: "auto" }}><PrintButton /></span>}
        </form>
        <p className="no-print" style={{ ...muted, marginBottom: 8 }}>{t("supervision.subtitle")}</p>
        {error && <div role="alert" className="no-print" style={{ background: "#FDEAEA", color: "#C0392B", borderRadius: 8, padding: "8px 12px", fontSize: 12.5 }}>{error}</div>}
        {report && <Report report={report} lang={lang} />}
      </div>
    </div>
  )
}

function Report({ report: r, lang }: { report: SupervisionReport; lang: (typeof APP_LANGUAGES)[number] }) {
  const t = translator(lang)
  const licensed = r.capacity.licensed_places
  return (
    <div className="kh-card kh-print-area" lang={lang} style={{ padding: "20px 22px", display: "flex", flexDirection: "column", gap: 22, flexShrink: 0 }}>
      <div>
        <h1 className="kh-h1" style={{ marginBottom: 2 }}>{t("supervision.title")} — {r.location.name}</h1>
        <div className="kh-sub">
          {t("supervision.period")}: {formatDateL(lang, r.from)}–{formatDateL(lang, r.until)} · {t("supervision.generatedOn", { date: formatDateTimeL(lang, r.generated_at) })}
        </div>
      </div>

      <section>
        <h2 style={h2}>{t("supervision.places")}</h2>
        <div className="kh-field-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
          <div className="kh-stat-card"><div style={muted}>{t("supervision.licensed")}</div><div style={{ fontSize: 22 }}>{licensed ?? t("supervision.notEntered")}</div></div>
          <div className="kh-stat-card"><div style={muted}>{t("supervision.classCapacity")}</div><div style={{ fontSize: 22 }}>{formatNumberL(lang, r.capacity.classes_capacity)}</div></div>
        </div>
        {r.capacity.over > 0 && (
          <p role="alert" style={{ margin: "8px 0 0", padding: "6px 10px", background: "#FEF3E2", color: "#8A5A10", borderRadius: 8, fontSize: 12.5 }}>
            {t("supervision.capacityWarning", { capacity: r.capacity.classes_capacity, licensed: licensed ?? 0 })}
          </p>
        )}
        <div style={{ overflowX: "auto", marginTop: 10 }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>
              <th style={th}>{t("supervision.weekday")}</th>
              <th style={{ ...th, textAlign: "right" }}>{t("supervision.licensed")}</th>
              <th style={{ ...th, textAlign: "right" }}>{t("supervision.bookedPlaces")}</th>
              <th style={{ ...th, textAlign: "right" }}>{t("supervision.morning")}</th>
              <th style={{ ...th, textAlign: "right" }}>{t("supervision.afternoon")}</th>
              <th style={{ ...th, textAlign: "right" }}>{t("supervision.free")}</th>
            </tr></thead>
            <tbody>
              {r.weekdays.map((d) => (
                <tr key={d.weekday}>
                  <td style={td}>{weekdayNameL(lang, d.weekday)}</td>
                  <td style={num}>{d.licensed ?? "—"}</td>
                  <td style={num}>{d.booked}</td>
                  <td style={num}>{d.am}</td>
                  <td style={num}>{d.pm}</td>
                  <td style={{ ...num, color: d.free !== null && d.free < 0 ? "#C0392B" : undefined, fontWeight: d.free !== null && d.free < 0 ? 600 : undefined }}>
                    {d.free === null ? "—" : d.free < 0 ? `${t("supervision.overLicence")} ${-d.free}` : d.free}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 style={h2}>{t("supervision.staff")}</h2>
        {r.staff.length === 0 ? <p style={muted}>{t("supervision.noStaff")}</p> : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr>
                <th style={th}>{t("supervision.name")}</th>
                <th style={th}>{t("supervision.position")}</th>
                <th style={th}>{t("supervision.qualification")}</th>
                <th style={{ ...th, textAlign: "right" }}>{t("supervision.pensum")}</th>
                {r.compliance_included && <th style={th}>{t("supervision.checks")}</th>}
                {r.compliance_included && <th style={th}>{t("supervision.complianceStatus")}</th>}
              </tr></thead>
              <tbody>
                {r.staff.map((s) => (
                  <tr key={s.user_id}>
                    <td style={td}>{s.name}</td>
                    <td style={td}>{s.position ?? "—"}</td>
                    <td style={td}>{t(`levels.${s.qualification ?? "none"}`)}</td>
                    <td style={num}>{s.pensum === null ? "—" : formatPercentL(lang, s.pensum)}</td>
                    {r.compliance_included && <td style={td}>
                      {s.compliance?.checks.length
                        ? s.compliance.checks.map((c) => `${t(`checks.${c.type}`)}: ${t(`checkStatus.${c.status}`)}`).join("; ")
                        : "—"}
                    </td>}
                    {r.compliance_included && <td style={{ ...td, fontWeight: 600, color: s.compliance?.status === "ok" ? "#2E5E3A" : "#8A5A10" }}>
                      {s.compliance ? t(`checkStatus.${s.compliance.status}`) : "—"}
                    </td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p style={muted}>{r.compliance_included ? t("supervision.noContent") : t("supervision.complianceHidden")}</p>
      </section>

      <section>
        <h2 style={h2}>{t("supervision.ratio")}</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>
              <th style={th}>{t("supervision.class")}</th>
              <th style={{ ...th, textAlign: "right" }}>{t("supervision.daysOpen")}</th>
              <th style={{ ...th, textAlign: "right" }}>{t("supervision.daysBreach")}</th>
              <th style={{ ...th, textAlign: "right" }}>{t("supervision.breachHours")}</th>
              <th style={{ ...th, textAlign: "right" }}>{t("supervision.compliantTime")}</th>
            </tr></thead>
            <tbody>
              {r.ratio.map((c) => (
                <tr key={c.class_id}>
                  <td style={td}>{c.class_name}</td>
                  <td style={num}>{c.days_open}</td>
                  <td style={num}>{c.days_with_breach}</td>
                  <td style={num}>{formatNumberL(lang, hours(c.breach_minutes), 1)}</td>
                  <td style={num}>{formatPercentL(lang, c.compliant_percent, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p style={muted}>{t("supervision.ratioNote")} {r.ratio_to < r.until ? `(${formatDateL(lang, r.from)}–${formatDateL(lang, r.ratio_to)})` : ""}</p>
      </section>

      <section>
        <h2 style={h2}>{t("supervision.incidents")}</h2>
        {!r.incidents ? <p style={muted}>{t("supervision.incidentsHidden")}</p>
          : r.incidents.total === 0 ? <p style={muted}>{t("supervision.noIncidents")}</p> : (
            <table style={{ width: "100%", maxWidth: 420, borderCollapse: "collapse" }}>
              <thead><tr><th style={th}>{t("supervision.type")}</th><th style={{ ...th, textAlign: "right" }}>{t("supervision.count")}</th></tr></thead>
              <tbody>
                {r.incidents.by_type.map((i) => <tr key={i.type}><td style={td}>{t(`incidentTypes.${i.type}`)}</td><td style={num}>{i.count}</td></tr>)}
                <tr><td style={{ ...td, fontWeight: 600 }}>{t("supervision.total")}</td><td style={{ ...num, fontWeight: 600 }}>{r.incidents.total}</td></tr>
                <tr><td style={td}>{t("supervision.serious")}</td><td style={num}>{r.incidents.by_severity.serious}</td></tr>
              </tbody>
            </table>
          )}
      </section>
    </div>
  )
}
