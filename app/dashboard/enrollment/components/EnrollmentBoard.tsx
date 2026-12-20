"use client"

import { useMemo, useState } from "react"
import { Briefcase, LayoutGrid, Plus, Settings2, Table2, Users } from "lucide-react"
import { DataTable, type Column } from "@/app/components/dashboard/DataTable"
import { StagePill, ScoreBadge, STAGE_TONE } from "@/app/components/dashboard/enrollment/badges"
import {
  OPEN_STAGES, SOURCE_LABELS, STAGE_LABELS, WAITLIST_STAGES,
  type EnquirySource, type PipelineEntry, type WaitlistStage,
} from "@/app/api/modules/waitlist/waitlist.types"
import { describeDays, type DayUnits } from "@/lib/bookings"
import type { PriorityWeights } from "@/lib/enrollment-priority"
import { formatDate } from "@/components/ui/helper"
import { EnquiryModal } from "./EnquiryModal"
import { NewEnquiryModal } from "./NewEnquiryModal"
import { PrioritySettingsModal } from "./PrioritySettingsModal"
import { errorOf, type EnrollmentContext } from "./types"

type Props = Omit<EnrollmentContext, "weights" | "units"> & {
  initial: PipelineEntry[]
  weights: PriorityWeights
  units: DayUnits
  initialClass: string | null
}

const CLOSED: WaitlistStage[] = ["declined", "withdrawn"]
const kidName = (e: PipelineEntry) => `${e.firstname ?? ""} ${e.lastname ?? ""}`.trim() || "—"

export function EnrollmentBoard(props: Props) {
  const { initial, initialClass, ...rest } = props
  const [entries, setEntries] = useState<PipelineEntry[]>(initial)
  const [weights, setWeights] = useState(props.weights)
  const [units, setUnits] = useState(props.units)
  const [view, setView] = useState<"board" | "table">("board")
  const [classFilter, setClassFilter] = useState<string>(initialClass ?? "")
  const [showClosed, setShowClosed] = useState(false)
  const [search, setSearch] = useState("")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [newOpen, setNewOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropStage, setDropStage] = useState<WaitlistStage | null>(null)
  const [error, setError] = useState<string | null>(null)

  const ctx: EnrollmentContext = { ...rest, weights, units }

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return entries.filter((e) => {
      if (classFilter === "__none" ? e.class_id !== null : classFilter && e.class_id !== classFilter) return false
      if (!showClosed && CLOSED.includes(e.stage)) return false
      if (q && !`${kidName(e)} ${e.family_name ?? ""}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [entries, classFilter, showClosed, search])

  const stages = WAITLIST_STAGES.filter((s) => showClosed || !CLOSED.includes(s))
  const openCount = entries.filter((e) => OPEN_STAGES.includes(e.stage)).length
  const selected = entries.find((e) => e.id === selectedId) ?? null

  function upsert(entry: PipelineEntry) {
    setEntries((prev) => (prev.some((e) => e.id === entry.id) ? prev.map((e) => (e.id === entry.id ? entry : e)) : [entry, ...prev]))
  }

  async function move(id: string, stage: WaitlistStage) {
    const before = entries.find((e) => e.id === id)
    if (!before || before.stage === stage || !props.canEdit) return
    setError(null)
    setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, stage } : e)))
    const res = await fetch(`/api/enrollment/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stage }),
    })
    if (!res.ok) {
      setEntries((prev) => prev.map((e) => (e.id === id ? before : e)))
      setError(await errorOf(res, "Could not move the enquiry"))
      return
    }
    upsert(await res.json())
  }

  const columns: Column<PipelineEntry>[] = [
    {
      key: "child", header: "Child",
      cell: (e) => (
        <button type="button" onClick={() => setSelectedId(e.id)} style={{ background: "none", border: "none", padding: 0, textAlign: "left", cursor: "pointer" }}>
          <div style={{ fontWeight: 600, color: "var(--kh-ink-900)", textDecoration: "underline", textDecorationColor: "var(--kh-ink-200)" }}>{kidName(e)}</div>
          <div style={{ fontSize: 11.5, color: "var(--kh-ink-400)" }}>{e.family_name ?? "—"}{e.kid_status === "prospect" ? " · prospect" : ""}</div>
        </button>
      ),
    },
    { key: "stage", header: "Stage", cell: (e) => <StagePill stage={e.stage} /> },
    { key: "score", header: "Score", cell: (e) => <ScoreBadge score={e.priority.total} title={e.priority.parts.map((p) => `${p.label}: ${p.points}`).join(" · ")} /> },
    { key: "class", header: "Class", cell: (e) => e.class_name ?? <span style={{ color: "var(--kh-ink-400)" }}>Any</span> },
    { key: "start", header: "Desired start", cell: (e) => formatDate(e.desired_start_date) },
    { key: "days", header: "Days", cell: (e) => (e.desired_days ? describeDays(e.desired_days) || "—" : "—") },
    { key: "care", header: "Care", cell: (e) => (e.care_percentage ? `${e.care_percentage}%` : "—") },
    { key: "since", header: "On list since", cell: (e) => formatDate(e.created_at) },
    { key: "source", header: "Source", cell: (e) => (e.source ? SOURCE_LABELS[e.source as EnquirySource] ?? e.source : "—") },
  ]

  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        <div className="kh-pills-row" role="tablist" aria-label="View">
          <button type="button" className={`kh-btn${view === "board" ? " kh-btn--primary" : ""}`} onClick={() => setView("board")}><LayoutGrid size={13} /> Board</button>
          <button type="button" className={`kh-btn${view === "table" ? " kh-btn--primary" : ""}`} onClick={() => setView("table")}><Table2 size={13} /> Table</button>
        </div>
        <select className="kh-btn" value={classFilter} onChange={(e) => setClassFilter(e.target.value)} aria-label="Class">
          <option value="">All classes</option>
          <option value="__none">No class yet</option>
          {props.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input className="kh-btn" style={{ minWidth: 160 }} placeholder="Search child or family…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "var(--kh-ink-600)" }}>
          <input type="checkbox" className="kh-checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
          Show declined / withdrawn
        </label>
        <span style={{ fontSize: 12, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)" }}>{openCount} open</span>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <button type="button" className="kh-btn" onClick={() => setSettingsOpen(true)}><Settings2 size={13} /> Priority</button>
          {props.canEdit && <button type="button" className="kh-btn kh-btn--primary" onClick={() => setNewOpen(true)}><Plus size={13} /> New enquiry</button>}
        </div>
      </div>

      {error && (
        <div role="alert" style={{ background: "#FDEAEA", color: "#C0392B", borderRadius: 8, padding: "8px 12px", fontSize: 12.5 }}>{error}</div>
      )}

      {view === "table" ? (
        <DataTable
          columns={columns}
          rows={visible}
          getRowKey={(e) => e.id}
          title="Pipeline"
          meta={`${visible.length} shown`}
        />
      ) : (
        <div style={{ display: "flex", gap: 12, overflowX: "auto", paddingBottom: 8, alignItems: "flex-start" }}>
          {stages.map((stage) => {
            const cards = visible.filter((e) => e.stage === stage)
            const tone = STAGE_TONE[stage]
            const isDrop = dropStage === stage && dragId !== null
            return (
              <section
                key={stage}
                aria-label={STAGE_LABELS[stage]}
                onDragOver={(ev) => { if (props.canEdit && dragId) { ev.preventDefault(); setDropStage(stage) } }}
                onDragLeave={() => setDropStage((s) => (s === stage ? null : s))}
                onDrop={(ev) => {
                  ev.preventDefault()
                  const id = ev.dataTransfer.getData("text/plain") || dragId
                  setDragId(null); setDropStage(null)
                  if (id) void move(id, stage)
                }}
                style={{
                  flex: "0 0 250px", background: isDrop ? "var(--kh-peach-bg)" : "var(--kh-bg)", borderRadius: 12,
                  border: `1px ${isDrop ? "dashed var(--kh-peach)" : "solid var(--kh-border-soft)"}`, padding: 8, minHeight: 120,
                }}
              >
                <header style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 4px 8px" }}>
                  <span className="kh-pill-dot" style={{ background: tone.color }} />
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--kh-ink-800)" }}>{STAGE_LABELS[stage]}</span>
                  <span style={{ marginLeft: "auto", fontSize: 11, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)" }}>{cards.length}</span>
                </header>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {cards.map((e) => (
                    <article
                      key={e.id}
                      draggable={props.canEdit}
                      onDragStart={(ev) => { ev.dataTransfer.setData("text/plain", e.id); ev.dataTransfer.effectAllowed = "move"; setDragId(e.id) }}
                      onDragEnd={() => { setDragId(null); setDropStage(null) }}
                      className="kh-card"
                      style={{ padding: 10, cursor: "pointer", opacity: dragId === e.id ? 0.5 : 1 }}
                      onClick={() => setSelectedId(e.id)}
                    >
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--kh-ink-900)" }}>{kidName(e)}</div>
                          <div style={{ fontSize: 11.5, color: "var(--kh-ink-400)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {e.class_name ?? "Any class"}{e.desired_start_date ? ` · from ${formatDate(e.desired_start_date)}` : ""}
                          </div>
                        </div>
                        <ScoreBadge score={e.priority.total} title={e.priority.parts.map((p) => `${p.label}: ${p.points}`).join(" · ")} />
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, fontSize: 11.5, color: "var(--kh-ink-500)" }}>
                        <span style={{ fontFamily: "var(--kh-font-mono)" }}>{e.desired_days ? describeDays(e.desired_days) || "No days" : "No days"}</span>
                        {e.sibling_enrolled && <span title="Sibling enrolled"><Users size={12} /></span>}
                        {e.employer_partner && <span title="Partner employer"><Briefcase size={12} /></span>}
                      </div>
                      {props.canEdit && (
                        // Keyboard / touch alternative to dragging.
                        <select
                          aria-label={`Move ${kidName(e)} to stage`}
                          value={e.stage}
                          onClick={(ev) => ev.stopPropagation()}
                          onChange={(ev) => void move(e.id, ev.target.value as WaitlistStage)}
                          style={{ marginTop: 8, width: "100%", fontSize: 11.5, padding: "4px 6px", borderRadius: 6, border: "1px solid var(--kh-border)", background: "var(--kh-paper)", color: "var(--kh-ink-700)" }}
                        >
                          {WAITLIST_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
                        </select>
                      )}
                    </article>
                  ))}
                  {cards.length === 0 && <div style={{ fontSize: 11.5, color: "var(--kh-ink-300)", textAlign: "center", padding: "14px 0" }}>Nothing here</div>}
                </div>
              </section>
            )
          })}
        </div>
      )}

      {selected && (
        <EnquiryModal
          key={selected.id}
          entry={selected}
          ctx={ctx}
          onClose={() => setSelectedId(null)}
          onSaved={upsert}
          onDeleted={(id) => { setEntries((prev) => prev.filter((e) => e.id !== id)); setSelectedId(null) }}
        />
      )}
      {newOpen && (
        <NewEnquiryModal
          ctx={ctx}
          defaultClassId={classFilter && classFilter !== "__none" ? classFilter : null}
          onClose={() => setNewOpen(false)}
          onCreated={(e) => { upsert(e); setNewOpen(false); setSelectedId(e.id) }}
        />
      )}
      {settingsOpen && (
        <PrioritySettingsModal
          weights={weights}
          units={units}
          canEdit={props.canEditSettings}
          onClose={() => setSettingsOpen(false)}
          onSaved={(w, u) => { setWeights(w); setUnits(u); setSettingsOpen(false); window.location.reload() }}
        />
      )}
    </>
  )
}
