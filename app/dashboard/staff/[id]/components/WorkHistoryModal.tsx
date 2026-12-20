"use client"

import { useState, useEffect, useTransition } from "react"
import type { WorkTrackingRow } from "./types"
import { DepartmentSelectPlain } from "@/components/ui/DepartmentSelect"
import { KhTooltip } from "@/components/ui/KhTooltip"
import { formatDateMedium } from "@/components/ui/helper"
import { QUALIFICATION_LABELS, QUALIFICATION_LEVELS } from "@/lib/ratio-engine"

/** Qualification, "counts toward the ratio" and Pensum: read by the staff ratio engine. */
function RatioFields({ qualification, counts, pensum, onChange }: {
  qualification: string; counts: boolean; pensum: string
  onChange: (v: { qualification?: string; counts?: boolean; pensum?: string }) => void
}) {
  return (
    <>
      <div>
        <label style={labelStyle}>Qualification (for ratios)</label>
        <select value={qualification} onChange={(e) => onChange({ qualification: e.target.value })} style={fieldStyle}>
          <option value="">Not set</option>
          {QUALIFICATION_LEVELS.map((q) => <option key={q} value={q}>{QUALIFICATION_LABELS[q]}</option>)}
        </select>
      </div>
      <div>
        <label style={labelStyle}>Pensum (%)</label>
        <input type="number" min={1} max={100} step={5} value={pensum} onChange={(e) => onChange({ pensum: e.target.value })} placeholder="e.g. 80" style={fieldStyle} />
      </div>
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "var(--kh-ink-700)" }}>
        <input type="checkbox" className="kh-checkbox" checked={counts} onChange={(e) => onChange({ counts: e.target.checked })} />
        Counts toward the staff ratio (untick for kitchen, admin…)
      </label>
    </>
  )
}

function ratioBody(v: { qualification: string; counts: boolean; pensum: string }) {
  return {
    qualification_level: v.qualification || null,
    counts_toward_ratio: v.counts,
    employment_percentage: v.pensum ? Number(v.pensum) : null,
  }
}

function ratioSummary(wt: WorkTrackingRow): string {
  const q = wt.qualification_level ? QUALIFICATION_LABELS[wt.qualification_level] : "Qualification not set"
  return [q, wt.counts_toward_ratio === false ? "not counted in ratio" : null, wt.employment_percentage ? `${wt.employment_percentage}%` : null]
    .filter(Boolean).join(" · ")
}

/** Edits the ratio fields of the current record in place (PATCH /api/work_tracking/:id). */
function EditRatio({ row, onSaved }: { row: WorkTrackingRow; onSaved: (r: WorkTrackingRow) => void }) {
  const [open, setOpen] = useState(false)
  const [v, setV] = useState({
    qualification: row.qualification_level ?? "", counts: row.counts_toward_ratio !== false,
    pensum: row.employment_percentage ? String(row.employment_percentage) : "",
  })
  const [error, setError] = useState("")
  const [saving, startSave] = useTransition()
  if (!open) {
    return <button type="button" className="kh-btn" style={{ fontSize: 11.5, padding: "3px 8px", marginTop: 6 }} onClick={() => setOpen(true)}>Edit ratio details</button>
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
      <RatioFields qualification={v.qualification} counts={v.counts} pensum={v.pensum} onChange={(x) => setV((p) => ({ ...p, ...x }))} />
      {error && <p style={{ fontSize: 12, color: "#D2592F", margin: 0 }}>{error}</p>}
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="kh-btn kh-btn--primary" style={{ fontSize: 12 }} disabled={saving} onClick={() => startSave(async () => {
          const res = await fetch(`/api/work_tracking/${row.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ratioBody(v)) })
          if (!res.ok) { setError((await res.json().catch(() => ({})))?.error ?? "Failed to save."); return }
          const saved = await res.json()
          onSaved({ ...row, qualification_level: saved.qualification_level, counts_toward_ratio: saved.counts_toward_ratio, employment_percentage: saved.employment_percentage })
          setOpen(false)
        })}>{saving ? "Saving…" : "Save"}</button>
        <button type="button" className="kh-btn" style={{ fontSize: 12 }} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  )
}

const fieldStyle: React.CSSProperties = {
  background: "var(--kh-ink-50)",
  border: "1px solid var(--kh-border)",
  borderRadius: 6,
  padding: "6px 10px",
  fontSize: 12.5,
  fontFamily: "inherit",
  outline: "none",
  width: "100%",
  color: "var(--kh-ink-900)",
  boxSizing: "border-box",
}

const labelStyle: React.CSSProperties = {
  fontSize: 11.5,
  color: "var(--kh-ink-400)",
  marginBottom: 4,
  display: "block",
}

function AddRecordForm({
  userId,
  onAdded,
}: {
  userId: string
  onAdded: (row: WorkTrackingRow) => void
}) {
  const [open, setOpen] = useState(false)
  const [saving, startSave] = useTransition()
  const [error, setError] = useState("")
  const [departmentId, setDepartmentId] = useState("")
  const [ratio, setRatio] = useState({ qualification: "", counts: true, pensum: "" })

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const body = {
      position_name: fd.get("position_name"),
      start_date:    fd.get("start_date"),
      department_id: departmentId || null,
      ...ratioBody(ratio),
    }
    startSave(async () => {
      const res = await fetch(`/api/users/${userId}/work-tracking`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      if (res.ok) {
        const newRow: WorkTrackingRow = await res.json()
        onAdded(newRow)
        setOpen(false)
        setDepartmentId("")
        setRatio({ qualification: "", counts: true, pensum: "" })
        setError("")
        ;(e.target as HTMLFormElement).reset()
      } else {
        const d = await res.json().catch(() => ({}))
        setError(d?.error ?? "Failed to create record.")
      }
    })
  }

  if (!open) {
    return (
      <button
        className="kh-btn kh-btn--primary"
        style={{ fontSize: 12.5, width: "100%" }}
        onClick={() => setOpen(true)}
      >
        + New position record
      </button>
    )
  }

  return (
    <div style={{ background: "var(--kh-ink-50)", border: "1px solid var(--kh-border)", borderRadius: 10, padding: "16px 18px" }}>
      <div style={{ fontWeight: 600, fontSize: 13, color: "var(--kh-ink-900)", marginBottom: 14, display: "flex", alignItems: "center" }}>
        New position record
        <KhTooltip label="What happens when I add a new position?">
          Adding a new position automatically closes their current one — its end date is set to today. Use this when someone changes role or department.
        </KhTooltip>
      </div>
      <form onSubmit={handleSubmit}>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div>
            <label style={labelStyle}>Position / Title *</label>
            <input name="position_name" required placeholder="e.g. Lead Educator" style={fieldStyle} />
          </div>
          <div>
            <label style={labelStyle}>Start date *</label>
            <input name="start_date" type="date" required style={fieldStyle} />
          </div>
          <div>
            <label style={labelStyle}>Department</label>
            <DepartmentSelectPlain value={departmentId} onChange={setDepartmentId} style={fieldStyle} />
          </div>
          <RatioFields qualification={ratio.qualification} counts={ratio.counts} pensum={ratio.pensum} onChange={(x) => setRatio((p) => ({ ...p, ...x }))} />
        </div>

        {error && <p style={{ fontSize: 12, color: "#D2592F", marginTop: 10 }}>{error}</p>}

        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <button type="submit" disabled={saving} className="kh-btn kh-btn--primary" style={{ fontSize: 12.5 }}>
            {saving ? "Saving…" : "Create record"}
          </button>
          <button type="button" className="kh-btn" style={{ fontSize: 12.5 }} onClick={() => { setOpen(false); setDepartmentId(""); setError("") }}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  )
}

export function WorkHistoryModal({ userId, onClose }: { userId: string; onClose: () => void }) {
  const [history, setHistory] = useState<WorkTrackingRow[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => {
    fetch(`/api/users/${userId}/work-tracking`)
      .then(r => r.json())
      .then(d => { setHistory(Array.isArray(d) ? d : []); setLoading(false) })
      .catch(() => { setError("Failed to load history."); setLoading(false) })
  }, [userId])

  function handleAdded(newRow: WorkTrackingRow) {
    setHistory(prev => {
      if (!prev) return [newRow]
      // mark the previous current record as closed (end_date = today) in UI
      return [newRow, ...prev.map(r => r.end_date === null ? { ...r, end_date: new Date().toISOString().slice(0, 10) } : r)]
    })
  }

  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 1000, display: "flex", alignItems: "flex-end", justifyContent: "flex-end" }}
      onClick={onClose}
    >
      <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.25)" }} />

      <div
        style={{
          position: "relative", zIndex: 1,
          width: 500, height: "100vh",
          background: "var(--kh-surface)",
          boxShadow: "-4px 0 24px rgba(0,0,0,0.12)",
          display: "flex", flexDirection: "column",
          overflow: "hidden",
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* header */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "20px 24px", borderBottom: "1px solid var(--kh-border)", flexShrink: 0 }}>
          <div>
            <div style={{ fontFamily: "var(--kh-font-serif)", fontSize: 20, color: "var(--kh-ink-900)" }}>Employment History</div>
            <div style={{ fontSize: 12, color: "var(--kh-ink-400)", marginTop: 2 }}>All work tracking records</div>
          </div>
          <button
            onClick={onClose}
            style={{ background: "none", border: "none", cursor: "pointer", fontSize: 18, color: "var(--kh-ink-400)", lineHeight: 1, padding: 4 }}
          >
            ✕
          </button>
        </div>

        {/* scrollable body */}
        <div style={{ flex: 1, overflowY: "auto", padding: "20px 24px", display: "flex", flexDirection: "column", gap: 20 }}>

          {/* Add record */}
          <AddRecordForm userId={userId} onAdded={handleAdded} />

          {/* divider */}
          {!loading && history && history.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ flex: 1, height: 1, background: "var(--kh-border)" }} />
              <span style={{ fontSize: 11, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)", textTransform: "uppercase", letterSpacing: ".06em" }}>History</span>
              <div style={{ flex: 1, height: 1, background: "var(--kh-border)" }} />
            </div>
          )}

          {loading && (
            <div style={{ textAlign: "center", padding: 40, color: "var(--kh-ink-400)", fontSize: 13 }}>Loading…</div>
          )}
          {error && (
            <div style={{ color: "#D2592F", fontSize: 13 }}>{error}</div>
          )}
          {!loading && !error && history && history.length === 0 && (
            <div style={{ textAlign: "center", padding: 20 }}>
              <div style={{ fontSize: 13, color: "var(--kh-ink-400)" }}>No work tracking records yet.</div>
            </div>
          )}

          {!loading && !error && history && history.length > 0 && (
            <div style={{ position: "relative" }}>
              <div style={{ position: "absolute", left: 11, top: 8, bottom: 8, width: 2, background: "var(--kh-border)" }} />
              <div style={{ display: "flex", flexDirection: "column" }}>
                {history.map((wt, i) => {
                  const isCurrent = wt.end_date === null
                  return (
                    <div key={wt.id} style={{ display: "flex", gap: 18, paddingBottom: i < history.length - 1 ? 24 : 0 }}>
                      <div style={{ flexShrink: 0, width: 24, display: "flex", justifyContent: "center", paddingTop: 3 }}>
                        <div style={{
                          width: 12, height: 12, borderRadius: "50%",
                          background: isCurrent ? "var(--kh-peach)" : "var(--kh-border)",
                          border: isCurrent ? "2px solid #F0C4A8" : "2px solid var(--kh-border-soft)",
                          boxSizing: "border-box",
                          position: "relative", zIndex: 1,
                        }} />
                      </div>

                      <div style={{ flex: 1, paddingBottom: 4 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                          <span style={{ fontSize: 14, fontWeight: 600, color: "var(--kh-ink-900)" }}>
                            {wt.position_name ?? "—"}
                          </span>
                          {isCurrent && (
                            <span style={{ fontSize: 10, fontWeight: 600, background: "#E8F5EC", color: "#3A8C50", borderRadius: 99, padding: "2px 8px" }}>
                              Current
                            </span>
                          )}
                        </div>
                        {wt.department && (
                          <div style={{ fontSize: 12.5, color: "var(--kh-ink-500)", marginBottom: 4 }}>
                            {wt.department.name}
                          </div>
                        )}
                        <div style={{ fontSize: 11.5, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)" }}>
                          {formatDateMedium(wt.start_date, "Present")} → {formatDateMedium(wt.end_date, "Present")}
                        </div>
                        <div style={{ fontSize: 12, color: wt.qualification_level ? "var(--kh-ink-500)" : "#B07A1A", marginTop: 4 }}>
                          {ratioSummary(wt)}
                        </div>
                        {isCurrent && (
                          <EditRatio row={wt} onSaved={(r) => setHistory((prev) => prev?.map((x) => (x.id === r.id ? r : x)) ?? null)} />
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
