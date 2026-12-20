import Link from "next/link"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { Download } from "lucide-react"
import { verifyToken, cookieName } from "@/lib/auth"
import { getMyPermissionLevel } from "@/lib/permissions/can"
import { AccessDenied } from "@/app/components/dashboard/AccessDenied"
import MobileMenuButton from "@/app/components/dashboard/MobileMenuButton"
import { PrintButton } from "@/app/dashboard/classes/[id]/allergy-sheet/PrintButton"
import { RatioPill } from "@/app/components/dashboard/ratio/HeatStrip"
import { RatioRepository } from "@/app/api/modules/ratio/ratio.repository"
import { RatioService } from "@/app/api/modules/ratio/ratio.service"
import { QUALIFICATION_LABELS, QUALIFICATION_LEVELS } from "@/lib/ratio-engine"
import { localToday } from "@/lib/zurich-time"
import { formatDate } from "@/components/ui/helper"

export const dynamic = "force-dynamic"

const hours = (min: number) => (min / 60).toFixed(1)

export default async function RatioReportPage({ searchParams }: { searchParams: Promise<{ month?: string; location?: string }> }) {
  const store = await cookies()
  const token = store.get(cookieName())?.value ?? null
  if (!token) redirect("/login")
  const session = await verifyToken(token)
  if (!session) redirect("/login")
  const level = await getMyPermissionLevel(session, "roster")
  if (level === "none" || level === "own_only") return <AccessDenied />

  const sp = await searchParams
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : localToday().slice(0, 7)
  const locations = await RatioRepository.locations(session.tenant_id)
  const locationId = locations.find((l) => l.id === sp.location)?.id
  const report = month > localToday().slice(0, 7) ? null : await RatioService.monthlyReport(session.tenant_id, month, { locationId })
  const locationName = locationId ? locations.find((l) => l.id === locationId)?.name : "All locations"
  const issues = report?.rows.filter((r) => r.status === "breach" || r.status === "tight") ?? []
  const totals = report?.summary.reduce((t, s) => ({ open: t.open + s.open_minutes, breach: t.breach + s.breach_minutes, tight: t.tight + s.tight_minutes }), { open: 0, breach: 0, tight: 0 })
  const xlsx = `/api/ratio/report?month=${month}&format=xlsx${locationId ? `&location_id=${locationId}` : ""}`

  return (
    <div className="kh-page">
      <header className="kh-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <MobileMenuButton />
          <nav className="kh-breadcrumb">
            <span className="kh-breadcrumb-parent">Kinderhub</span>
            <span className="kh-breadcrumb-sep">/</span>
            <Link href="/dashboard/staff" className="kh-breadcrumb-parent" style={{ textDecoration: "none" }}>Staff</Link>
            <span className="kh-breadcrumb-sep">/</span>
            <Link href="/dashboard/staff/roster" className="kh-breadcrumb-parent" style={{ textDecoration: "none" }}>Roster</Link>
            <span className="kh-breadcrumb-sep">/</span>
            <span className="kh-breadcrumb-current">Compliance report</span>
          </nav>
        </div>
      </header>
      <div className="kh-content">
        <form className="no-print" method="get" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <input type="month" name="month" defaultValue={month} className="kh-btn" aria-label="Month" />
          <select name="location" defaultValue={locationId ?? ""} className="kh-btn" aria-label="Location">
            <option value="">All locations</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <button type="submit" className="kh-btn">Show</button>
          <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
            <PrintButton />
            {report && <a href={xlsx} className="kh-btn" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Download size={13} /> Excel</a>}
          </span>
        </form>
        <p className="no-print" style={{ fontSize: 11.5, color: "var(--kh-ink-400)", margin: 0 }}>
          For a PDF, choose Print → “Save as PDF”.
        </p>

        <div className="kh-card kh-print-area" style={{ padding: "20px 22px", display: "flex", flexDirection: "column", gap: 18 }}>
          <div>
            <h1 className="kh-h1" style={{ marginBottom: 2 }}>Ratio compliance — {month.slice(5)}/{month.slice(0, 4)}</h1>
            <div className="kh-sub">
              {locationName}
              {report ? ` · ${formatDate(report.from)}–${formatDate(report.to)}` : ""} · printed {formatDate(new Date())}
            </div>
          </div>

          {!report ? (
            <p style={{ fontSize: 13, color: "var(--kh-ink-500)" }}>This month has not started yet.</p>
          ) : (
            <>
              <div className="kh-kpi-strip">
                <div className="kh-stat-card"><div className="kh-stat-label">Open hours</div><div className="kh-stat-value">{hours(totals!.open)}</div></div>
                <div className="kh-stat-card"><div className="kh-stat-label">Breach hours</div><div className="kh-stat-value" style={{ color: totals!.breach ? "#C0392B" : undefined }}>{hours(totals!.breach)}</div></div>
                <div className="kh-stat-card"><div className="kh-stat-label">Tight hours</div><div className="kh-stat-value">{hours(totals!.tight)}</div></div>
                <div className="kh-stat-card">
                  <div className="kh-stat-label">Compliant time</div>
                  <div className="kh-stat-value">{totals!.open ? Math.round(((totals!.open - totals!.breach) / totals!.open) * 1000) / 10 : 100}%</div>
                </div>
              </div>

              <section>
                <h2 style={{ fontFamily: "var(--kh-font-serif)", fontSize: 20, fontWeight: 400, margin: "0 0 8px" }}>By class</h2>
                <div className="kh-table-scroll">
                  <table className="kh-table" style={{ fontSize: 12 }}>
                    <thead><tr><th>Class</th><th>Location</th><th>Days open</th><th>Days with breach</th><th>Open h</th><th>Tight h</th><th>Breach h</th><th>Compliant</th></tr></thead>
                    <tbody>
                      {report.summary.map((s) => (
                        <tr key={s.class_id}>
                          <td style={{ fontWeight: 600 }}>{s.class_name}</td><td>{s.location_name}</td><td>{s.days_open}</td>
                          <td style={{ color: s.days_with_breach ? "#C0392B" : undefined }}>{s.days_with_breach}</td>
                          <td>{hours(s.open_minutes)}</td><td>{hours(s.tight_minutes)}</td><td>{hours(s.breach_minutes)}</td><td>{s.compliant_percent}%</td>
                        </tr>
                      ))}
                      {!report.summary.length && <tr><td colSpan={8} style={{ color: "var(--kh-ink-400)" }}>No classes.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </section>

              <section>
                <h2 style={{ fontFamily: "var(--kh-font-serif)", fontSize: 20, fontWeight: 400, margin: "0 0 8px" }}>Days with a breach or tight ratio</h2>
                <div className="kh-table-scroll">
                  <table className="kh-table" style={{ fontSize: 12 }}>
                    <thead><tr><th>Date</th><th>Class</th><th>Status</th><th>Breach min</th><th>Tight min</th><th>Worst slot</th><th>Children / needed / on floor</th><th>Reason</th><th>Based on</th></tr></thead>
                    <tbody>
                      {issues.map((r) => (
                        <tr key={`${r.class_id}-${r.date}`}>
                          <td>{formatDate(r.date)}</td><td>{r.class_name}</td><td><RatioPill status={r.status} /></td>
                          <td>{r.breach_minutes}</td><td>{r.tight_minutes}</td><td>{r.worst_time ?? "—"}</td>
                          <td>{r.worst_children ?? "—"} / {r.worst_required ?? "—"} / {r.worst_staff ?? "—"}</td>
                          <td>{r.worst_reason ?? ""}</td><td>{r.source}</td>
                        </tr>
                      ))}
                      {!issues.length && <tr><td colSpan={9} style={{ color: "var(--kh-ink-400)" }}>Ratio met on every open day.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </section>

              <section style={{ fontSize: 11.5, color: "var(--kh-ink-500)", lineHeight: 1.55 }}>
                <strong>Method.</strong> Each class day is checked every 30 minutes. Children are counted from check-ins where the day has any, otherwise from bookings.
                Staff needed = Σ weight ÷ children per staff ({report.rules.bands.map((b) => `${b.label}: ${b.children_per_staff} per staff, weight ${b.weight}`).join("; ")}).
                Staff on the floor are the people on a shift in the class for the whole half hour, breaks excluded, weighted{" "}
                {QUALIFICATION_LEVELS.map((q) => `${QUALIFICATION_LABELS[q]} ${report.rules.staff_factors[q]}`).join(", ")}.
                {report.rules.require_qualified ? " A half hour without a qualified person is a breach." : ""} “Tight” = at least {Math.round(report.rules.tight_threshold * 100)}% of capacity in use.
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
