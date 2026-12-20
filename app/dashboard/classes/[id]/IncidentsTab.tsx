"use client"

import { useEffect, useMemo, useState } from "react"
import { Plus } from "lucide-react"
import type { Kids } from "@/app/api/modules/kids/kids.types"
import { INCIDENT_STATUSES, STATUS_LABELS, type IncidentStatus, type IncidentView } from "@/app/api/modules/incidents/incidents.types"
import { Spinner } from "@/components/ui/Spinner"
import { IncidentCard } from "@/app/dashboard/incidents/components/IncidentCard"
import { ReportIncidentModal } from "@/app/dashboard/incidents/components/ReportIncidentModal"
import { NotifyParentModal } from "@/app/dashboard/incidents/components/NotifyParentModal"

type Filter = "open" | "all" | IncidentStatus

/** Class → Incidents. The server decides every action (incident.actions); this only shows them. */
export default function IncidentsTab({ classId, roster, readOnly = false, canEditHealth = false }: {
  classId: string
  roster: Kids[]
  readOnly?: boolean
  canEditHealth?: boolean
}) {
  const [incidents, setIncidents] = useState<IncidentView[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>("open")
  const [reporting, setReporting] = useState(false)
  const [editing, setEditing] = useState<IncidentView | null>(null)
  const [notifying, setNotifying] = useState<IncidentView | null>(null)

  useEffect(() => {
    let alive = true
    fetch(`/api/classes/${classId}/incidents`, { cache: "no-store" })
      .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => null) }))
      .then(({ ok, body }) => {
        if (!alive) return
        if (ok && Array.isArray(body)) setIncidents(body)
        else { setIncidents([]); setError(body?.error ?? "Could not load incidents.") }
      })
    return () => { alive = false }
  }, [classId])

  const upsert = (i: IncidentView) => setIncidents((prev) => {
    const list = prev ?? []
    return list.some((x) => x.id === i.id) ? list.map((x) => (x.id === i.id ? i : x)) : [i, ...list]
  })

  const shown = useMemo(() => (incidents ?? []).filter((i) =>
    filter === "all" ? true : filter === "open" ? i.status !== "closed" : i.status === filter), [incidents, filter])

  if (incidents === null) {
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "32px 0", fontSize: 13, color: "var(--kh-ink-400)" }}>
        <Spinner size="md" /> Loading…
      </div>
    )
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 860 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--kh-ink-800)" }}>Incidents</span>
        <span style={{ fontSize: 11, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)" }}>{incidents.length} logged</span>
        <select aria-label="Filter by status" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="kh-input" style={{ width: "auto", fontSize: 12, padding: "5px 8px" }}>
          <option value="open">Open</option>
          <option value="all">All</option>
          {INCIDENT_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </select>
        {!readOnly && (
          <button type="button" className="kh-btn kh-btn--primary" onClick={() => setReporting(true)} style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5 }}>
            <Plus size={13} /> Report incident
          </button>
        )}
      </div>

      {error && <div role="alert" style={{ fontSize: 12.5, color: "#B42318" }}>{error}</div>}

      {shown.length === 0 ? (
        <div className="kh-card" style={{ padding: "32px 16px", textAlign: "center", fontSize: 13, color: "var(--kh-ink-400)" }}>
          {incidents.length === 0 ? "No incidents logged for this class." : "No incidents match this filter."}
        </div>
      ) : shown.map((i) => (
        <IncidentCard key={i.id} incident={i} classId={classId} onChanged={upsert}
          onDeleted={(id) => setIncidents((prev) => (prev ?? []).filter((x) => x.id !== id))}
          onEdit={setEditing} onNotify={setNotifying} />
      ))}

      {reporting && <ReportIncidentModal classId={classId} roster={roster} canEditHealth={canEditHealth} onClose={() => setReporting(false)} onSaved={upsert} />}
      {editing && <ReportIncidentModal classId={classId} roster={roster} incident={editing} canEditHealth={canEditHealth} onClose={() => setEditing(null)} onSaved={upsert} />}
      {notifying && <NotifyParentModal classId={classId} incident={notifying} onClose={() => setNotifying(null)} onDone={upsert} />}
    </div>
  )
}
