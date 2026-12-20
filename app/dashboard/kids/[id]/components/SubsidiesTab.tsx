"use client"

import { useEffect, useState } from "react"
import { Copy, Plus } from "lucide-react"
import { formatDate } from "@/components/ui/helper"
import { formatMinor } from "@/lib/billing/money"
import { SUBSIDY_STATUS_LABELS } from "@/lib/billing/subsidy"
import type { KidSubsidiesOverview, KidSubsidyView } from "@/app/api/modules/subsidies/subsidies.types"
import { send } from "./api"
import { KidSubsidyModal } from "./KidSubsidyModal"

const mono: React.CSSProperties = { fontFamily: "var(--kh-font-mono)", fontSize: 12.5 }
const STATUS_COLOR = { pending: "#B07A1A", approved: "#3A8C50", ended: "var(--kh-ink-400)" } as const

export function amountText(s: Pick<KidSubsidyView, "amount_type" | "amount_minor" | "percent" | "currency">): string {
  if (s.amount_type === "percentage") return `${s.percent} % of the fee`
  return `${formatMinor(s.amount_minor ?? 0, s.currency ?? "CHF")} ${s.amount_type === "fixed_month" ? "per month" : "per day"}`
}

/** Child profile → Subsidies: decisions, letters, care-% warnings and the place confirmation. */
export function SubsidiesTab({ kidId, canEdit }: { kidId: string; canEdit: boolean }) {
  const [data, setData] = useState<KidSubsidiesOverview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [editing, setEditing] = useState<KidSubsidyView | "new" | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    send<KidSubsidiesOverview>(`/api/children/${kidId}/subsidies`).then((r) => {
      if (!alive) return
      if (r.ok) { setData(r.data); setError(null) } else setError(r.error)
    })
    return () => { alive = false }
  }, [kidId, version])

  async function copy(id: string, text: string) {
    try { await navigator.clipboard.writeText(text); setCopied(id); setTimeout(() => setCopied(null), 1500) } catch { setError("Couldn't copy: select the text instead") }
  }

  if (error && !data) return <div role="alert" style={{ color: "#C0392B", fontSize: 13 }}>{error}</div>
  if (!data) return <div style={{ fontSize: 13, color: "var(--kh-ink-400)" }}>Loading…</div>

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="kh-card" style={{ overflow: "hidden" }}>
        <div className="kh-card-header">
          <span className="kh-card-title">Subsidies</span>
          {canEdit && <button type="button" className="kh-btn" onClick={() => setEditing("new")}><Plus size={12} /> Subsidy</button>}
        </div>
        <div className="kh-table-scroll">
          <table className="kh-table" style={{ width: "100%" }}>
            <thead><tr><th>Programme</th><th>Period</th><th>Amount</th><th>Confirmed</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data.subsidies.map((s) => (
                <tr key={s.id} style={{ verticalAlign: "top" }}>
                  <td style={{ fontSize: 13, fontWeight: 500 }}>
                    {s.program_name}
                    {s.reference_number && <div style={{ ...mono, fontSize: 11.5, color: "var(--kh-ink-400)" }}>ref {s.reference_number}</div>}
                    {s.files.map((f) => <div key={f.id} style={{ fontSize: 11.5 }}>{f.url ? <a href={f.url} target="_blank" rel="noreferrer">{f.name}</a> : f.name}</div>)}
                    {s.warnings.map((w, i) => <div key={i} style={{ fontSize: 11.5, color: "#B07A1A", fontWeight: 400 }}>⚠ {w}</div>)}
                  </td>
                  <td style={{ ...mono, whiteSpace: "nowrap" }}>{formatDate(s.valid_from)} – {s.valid_until ? formatDate(s.valid_until) : "open"}</td>
                  <td style={{ fontSize: 12.5 }}>{amountText(s)}</td>
                  <td style={mono}>{s.confirmed_care_percentage != null ? `${s.confirmed_care_percentage} %` : "—"}</td>
                  <td style={{ fontSize: 12.5, color: STATUS_COLOR[s.status] }}>{SUBSIDY_STATUS_LABELS[s.status]}</td>
                  <td>{canEdit && <button type="button" className="kh-btn" onClick={() => setEditing(s)}>Edit</button>}</td>
                </tr>
              ))}
              {!data.subsidies.length && <tr><td colSpan={6} style={{ fontSize: 13, color: "var(--kh-ink-400)" }}>No subsidies recorded.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <div className="kh-card-title" style={{ marginBottom: 8 }}>Place confirmation</div>
        <p style={{ fontSize: 12.5, color: "var(--kh-ink-500)", margin: "0 0 10px" }}>
          The values a voucher portal (e.g. kiBon) asks for, per current or planned booking. Copy them into the portal.
        </p>
        {!data.confirmations.length && <div style={{ fontSize: 13, color: "var(--kh-ink-400)" }}>No current or planned booking.</div>}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 12 }}>
          {data.confirmations.map((c) => (
            <div key={c.booking_id} className="kh-card" style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 13.5, fontWeight: 600 }}>{c.class_name}</span>
                <span className="kh-pill" style={{ fontSize: 11 }}>{c.booking_status}</span>
                <button type="button" className="kh-btn" style={{ marginLeft: "auto" }} onClick={() => copy(c.booking_id, c.text)}>
                  <Copy size={12} /> {copied === c.booking_id ? "Copied" : "Copy"}
                </button>
              </div>
              <div className="kh-field-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px 12px", fontSize: 12.5 }}>
                <span style={{ color: "var(--kh-ink-400)" }}>Start</span><span style={mono}>{formatDate(c.start)}</span>
                <span style={{ color: "var(--kh-ink-400)" }}>End</span><span style={mono}>{c.end ? formatDate(c.end) : "open"}</span>
                <span style={{ color: "var(--kh-ink-400)" }}>Days per week</span><span style={mono}>{c.days_per_week}</span>
                <span style={{ color: "var(--kh-ink-400)" }}>Care %</span><span style={mono}>{c.care_percentage} %</span>
                <span style={{ color: "var(--kh-ink-400)" }}>Monthly fee</span><span style={mono}>{c.monthly_fee_minor === null ? "—" : formatMinor(c.monthly_fee_minor)}</span>
                <span style={{ color: "var(--kh-ink-400)" }}>Meals</span><span style={mono}>{c.meals_per_week ? `${c.meals_per_week}/week · ${formatMinor(c.meal_price_minor)}` : "none"}</span>
              </div>
              <div style={{ fontSize: 11.5, color: "var(--kh-ink-400)" }}>{c.fee_basis}</div>
              {c.warnings.map((w, i) => <div key={i} style={{ fontSize: 12, color: "#B07A1A" }}>⚠ {w}</div>)}
              <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 11.5, background: "var(--kh-ink-50)", border: "1px solid var(--kh-border)", borderRadius: 8, padding: "8px 10px", fontFamily: "var(--kh-font-mono)" }}>{c.text}</pre>
            </div>
          ))}
        </div>
      </div>

      {editing && (
        <KidSubsidyModal key={editing === "new" ? "new" : editing.id} kidId={kidId} subsidy={editing === "new" ? null : editing}
          programs={data.programs} bookings={data.bookings}
          onClose={() => { setEditing(null); setVersion((v) => v + 1) }}
          onSaved={() => { setEditing(null); setVersion((v) => v + 1) }} />
      )}
    </div>
  )
}
