"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Download, ListChecks } from "lucide-react"
import { CheckStatusPill } from "@/app/components/dashboard/compliance/CheckStatusPill"
import { formatDate } from "@/components/ui/helper"
import { CHECK_STATUS_LABELS, STAFF_CHECK_LABELS, type CheckStatus, type ComplianceRules } from "@/lib/staff-compliance"
import type { ComplianceOverviewRow, NewHireRow } from "@/app/api/modules/staff_compliance/staff_compliance.types"
import { ComplianceRulesModal } from "./ComplianceRulesModal"

type Overview = { today: string; rules: ComplianceRules; staff_count: number; rows: ComplianceOverviewRow[] }
type NewHires = { today: string; from: string; days: number; rows: NewHireRow[] }

const TABS = ["Needs attention", "New hires"] as const
type Tab = typeof TABS[number]
const FILTERS: ("all" | Exclude<CheckStatus, "ok">)[] = ["all", "expired", "missing", "expiring", "unverified"]

function profileLink(userId: string) {
  return `/dashboard/staff/${userId}?tab=Compliance`
}

export function ComplianceBoard({ canEditRules }: { canEditRules: boolean }) {
  const [tab, setTab] = useState<Tab>("Needs attention")
  const [overview, setOverview] = useState<Overview | null>(null)
  const [hires, setHires] = useState<NewHires | null>(null)
  const [days, setDays] = useState<number | null>(null)
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all")
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [rulesOpen, setRulesOpen] = useState(false)

  useEffect(() => {
    let alive = true
    const url = tab === "Needs attention" ? "/api/staff-compliance" : `/api/staff-compliance/new-hires${days ? `?days=${days}` : ""}`
    fetch(url)
      .then(async (res) => {
        const body = await res.json().catch(() => null)
        if (!alive) return
        if (!res.ok) { setError(body?.error ?? "Could not load staff checks"); return }
        setError(null)
        if (tab === "Needs attention") setOverview(body)
        else setHires(body)
      })
      .catch(() => { if (alive) setError("Could not load staff checks") })
    return () => { alive = false }
  }, [tab, days, version])

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: overview?.rows.length ?? 0 }
    for (const r of overview?.rows ?? []) c[r.status] = (c[r.status] ?? 0) + 1
    return c
  }, [overview])
  const rows = (overview?.rows ?? []).filter((r) => filter === "all" || r.status === filter)

  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <div className="kh-tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={`kh-tab${tab === t ? " kh-tab--active" : ""}`} onClick={() => setTab(t)}>{t}</button>
          ))}
        </div>
        <button type="button" className="kh-btn" style={{ marginLeft: "auto" }} onClick={() => setRulesOpen(true)}>
          <ListChecks size={13} /> Required checks
        </button>
      </div>

      {error && <div role="alert" style={{ background: "#FDEAEA", color: "#C0392B", borderRadius: 8, padding: "8px 12px", fontSize: 12.5 }}>{error}</div>}

      {tab === "Needs attention" && (
        <>
          <div className="kh-kpi-strip">
            {(["expired", "missing", "expiring", "unverified"] as const).map((s) => (
              <button key={s} type="button" className="kh-card" onClick={() => setFilter(filter === s ? "all" : s)}
                style={{ padding: "13px 16px", textAlign: "left", cursor: "pointer", outline: filter === s ? "2px solid var(--kh-peach)" : undefined }}>
                <div style={{ fontSize: 10.5, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)", textTransform: "uppercase", letterSpacing: ".06em" }}>
                  {s === "expiring" ? `Expiring in ${overview?.rules.expiring_within_days ?? 60} days` : CHECK_STATUS_LABELS[s]}
                </div>
                <div style={{ fontFamily: "var(--kh-font-serif)", fontSize: 26, color: "var(--kh-ink-900)", marginTop: 5 }}>{overview ? counts[s] ?? 0 : "—"}</div>
              </button>
            ))}
          </div>

          <div className="kh-card" style={{ overflow: "hidden" }}>
            <div className="kh-card-header" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
              {FILTERS.map((f) => (
                <button key={f} type="button" className={`kh-btn${filter === f ? " kh-btn--primary" : ""}`} style={{ padding: "3px 10px", fontSize: 12 }} onClick={() => setFilter(f)}>
                  {f === "all" ? "All" : CHECK_STATUS_LABELS[f]} {overview ? `(${counts[f] ?? 0})` : ""}
                </button>
              ))}
              {overview && <span className="kh-card-meta" style={{ marginLeft: "auto" }}>{overview.staff_count} active staff</span>}
            </div>
            <div className="kh-table-scroll">
              <table className="kh-table" style={{ fontSize: 12.5, minWidth: 620 }}>
                <thead><tr><th>Staff member</th><th>Check</th><th>Status</th><th>Due / expired</th><th /></tr></thead>
                <tbody>
                  {!overview && <tr><td colSpan={5} style={{ color: "var(--kh-ink-400)" }}>Loading…</td></tr>}
                  {overview && rows.length === 0 && (
                    <tr><td colSpan={5} style={{ color: "var(--kh-ink-400)" }}>{filter === "all" ? "Every required check is in place and verified." : "Nothing here."}</td></tr>
                  )}
                  {rows.map((r) => (
                    <tr key={`${r.user_id}-${r.type}`}>
                      <td>
                        <div style={{ fontWeight: 600, color: "var(--kh-ink-900)" }}>{r.name}</div>
                        {r.role_name && <div style={{ fontSize: 11, color: "var(--kh-ink-400)" }}>{r.role_name}</div>}
                      </td>
                      <td>{STAFF_CHECK_LABELS[r.type]}{!r.required && <span style={{ color: "var(--kh-ink-400)" }}> · optional</span>}</td>
                      <td><CheckStatusPill status={r.status} /></td>
                      <td style={{ whiteSpace: "nowrap" }}>{r.due ? formatDate(r.due) : "—"}</td>
                      <td style={{ textAlign: "right" }}><Link href={profileLink(r.user_id)} style={{ color: "var(--kh-peach-d)", fontSize: 12 }}>Open →</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {tab === "New hires" && (
        <div className="kh-card" style={{ overflow: "hidden" }}>
          <div className="kh-card-header" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            <span className="kh-card-title">Started since {hires ? formatDate(hires.from) : "…"}</span>
            <select className="kh-btn" aria-label="Window" value={days ?? hires?.days ?? ""} onChange={(e) => setDays(Number(e.target.value))}>
              {[...new Set([30, 60, 90, 180, 365, hires?.days ?? 90])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>Last {d} days</option>)}
            </select>
            <a className="kh-btn" style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6 }}
              href={`/api/staff-compliance/new-hires?format=xlsx${days ? `&days=${days}` : ""}`}>
              <Download size={13} /> Excel
            </a>
          </div>
          <div className="kh-table-scroll">
            <table className="kh-table" style={{ fontSize: 12.5, minWidth: 720 }}>
              <thead><tr><th>Staff member</th><th>Start</th><th>Overall</th><th>Required checks</th></tr></thead>
              <tbody>
                {!hires && <tr><td colSpan={4} style={{ color: "var(--kh-ink-400)" }}>Loading…</td></tr>}
                {hires && hires.rows.length === 0 && <tr><td colSpan={4} style={{ color: "var(--kh-ink-400)" }}>No one started in this period (by first work-history start date).</td></tr>}
                {hires?.rows.map((r) => (
                  <tr key={r.user_id}>
                    <td>
                      <Link href={profileLink(r.user_id)} style={{ fontWeight: 600, color: "var(--kh-ink-900)" }}>{r.name}</Link>
                      <div style={{ fontSize: 11, color: "var(--kh-ink-400)" }}>{[r.position_name, r.role_name].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {formatDate(r.start_date)}
                      {hires && r.start_date > hires.today && <div style={{ fontSize: 11, color: "#B07A1A" }}>not started yet</div>}
                    </td>
                    <td><CheckStatusPill status={r.status}>{r.status === "ok" ? "Ready" : CHECK_STATUS_LABELS[r.status]}</CheckStatusPill></td>
                    <td>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                        {r.checks.length === 0 && <span style={{ color: "var(--kh-ink-400)" }}>None required</span>}
                        {r.checks.map((c) => (
                          <CheckStatusPill key={c.type} status={c.status}>
                            {STAFF_CHECK_LABELS[c.type]}{c.status !== "ok" ? ` · ${CHECK_STATUS_LABELS[c.status].toLowerCase()}` : ""}
                          </CheckStatusPill>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {rulesOpen && (
        <ComplianceRulesModal canEdit={canEditRules} onClose={() => setRulesOpen(false)} onSaved={() => { setRulesOpen(false); setVersion((v) => v + 1) }} />
      )}
    </>
  )
}
