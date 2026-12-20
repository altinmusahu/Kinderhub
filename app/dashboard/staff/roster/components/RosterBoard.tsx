"use client"

import { useEffect, useMemo, useState } from "react"
import { ChevronLeft, ChevronRight, Plus, Scale } from "lucide-react"
import { HeatLegend, HeatStrip, RatioPill } from "@/app/components/dashboard/ratio/HeatStrip"
import { QUALIFICATION_LABELS, type RatioRules } from "@/lib/ratio-engine"
import { addDays, localToday, mondayOf, toMinutes, weekdayOf } from "@/lib/zurich-time"
import { formatDate } from "@/components/ui/helper"
import type { RosterStaff, ShiftView, LeaveOverlap } from "@/app/api/modules/staff_shifts/staff_shifts.types"
import type { WeekHeat } from "@/app/api/modules/ratio/ratio.types"
import { ShiftModal, type ShiftDraft } from "./ShiftModal"
import { RatioRulesModal } from "./RatioRulesModal"

type RosterData = {
  monday: string
  shifts: ShiftView[]
  staff: RosterStaff[]
  leave: (LeaveOverlap & { user_id: string })[]
  heat: WeekHeat
  classes: { id: string; name: string }[]
  can_edit: boolean
}

const SHORT = (date: string) => weekdayOf(date).slice(0, 3)
const worked = (s: ShiftView) => Math.max(0, toMinutes(s.end) - toMinutes(s.start) - s.break_minutes)

export function RosterBoard({ locations, initialLocation, initialWeek, rules: initialRules, canEdit, canDelete, canEditRules }: {
  locations: { id: string; name: string }[]
  initialLocation: string
  initialWeek: string
  rules: RatioRules
  canEdit: boolean
  canDelete: boolean
  canEditRules: boolean
}) {
  const [location, setLocation] = useState(initialLocation)
  const [week, setWeek] = useState(initialWeek)
  const [data, setData] = useState<RosterData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [draft, setDraft] = useState<ShiftDraft | null>(null)
  const [rulesOpen, setRulesOpen] = useState(false)
  const [rules, setRules] = useState(initialRules)
  const reload = () => setVersion((v) => v + 1)

  useEffect(() => {
    let alive = true
    fetch(`/api/roster?location_id=${location}&week=${week}`)
      .then(async (res) => {
        const body = await res.json().catch(() => null)
        if (!alive) return
        if (!res.ok) { setError(body?.error ?? "Could not load the roster"); return }
        setError(null)
        setData(body)
      })
      .catch(() => { if (alive) setError("Could not load the roster") })
    // Keep the URL shareable without a navigation.
    window.history.replaceState(null, "", `?location=${location}&week=${week}`)
    return () => { alive = false }
  }, [location, week, version])

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(week, i)), [week])
  const today = localToday()

  const staffRows = useMemo(() => {
    if (!data) return []
    const withShifts = new Set(data.shifts.map((s) => s.user_id))
    // Everyone with a shift here this week first, then the rest (to plan them in).
    return [...data.staff].sort((a, b) => Number(withShifts.has(b.id)) - Number(withShifts.has(a.id)) || a.name.localeCompare(b.name))
  }, [data])

  function leaveOn(userId: string, date: string) {
    return data?.leave.find((l) => l.user_id === userId && l.start_date <= date && l.end_date >= date) ?? null
  }

  function newShift(userId: string, date: string) {
    if (!canEdit) return
    setDraft({ id: null, user_id: userId, date, start: "07:30", end: "16:30", break_minutes: 30, class_id: data?.classes[0]?.id ?? null, status: "planned", notes: "" })
  }

  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <select className="kh-btn" value={location} onChange={(e) => setLocation(e.target.value)} aria-label="Location">
          {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <button type="button" className="kh-btn" aria-label="Previous week" onClick={() => setWeek(addDays(week, -7))}><ChevronLeft size={14} /></button>
          <span style={{ fontSize: 13, fontWeight: 600, padding: "0 6px", whiteSpace: "nowrap" }}>Week of {formatDate(week)}</span>
          <button type="button" className="kh-btn" aria-label="Next week" onClick={() => setWeek(addDays(week, 7))}><ChevronRight size={14} /></button>
          <button type="button" className="kh-btn" onClick={() => setWeek(mondayOf(today))}>This week</button>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <button type="button" className="kh-btn" onClick={() => setRulesOpen(true)}><Scale size={13} /> Ratio rules</button>
          {canEdit && (
            <button type="button" className="kh-btn kh-btn--primary" onClick={() => newShift(staffRows[0]?.id ?? "", days.includes(today) ? today : week)} disabled={!staffRows.length}>
              <Plus size={13} /> Add shift
            </button>
          )}
        </div>
      </div>

      {error && <div role="alert" style={{ background: "#FDEAEA", color: "#C0392B", borderRadius: 8, padding: "8px 12px", fontSize: 12.5 }}>{error}</div>}

      {!data ? (
        <div className="kh-card" style={{ padding: 30, textAlign: "center", color: "var(--kh-ink-400)", fontSize: 13 }}>Loading…</div>
      ) : (
        <>
          {/* Heat strip: planned ratio per half hour, the location and each class */}
          <div className="kh-card" style={{ padding: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>Planned ratio</span>
              <span style={{ fontSize: 11.5, color: "var(--kh-ink-400)" }}>booked children vs staff on shift, every 30 minutes</span>
              <span style={{ marginLeft: "auto" }}><HeatLegend /></span>
            </div>
            <div className="kh-table-scroll">
              <div style={{ display: "grid", gridTemplateColumns: `120px repeat(7, minmax(110px, 1fr))`, gap: 6, minWidth: 900, alignItems: "center" }}>
                <span />
                {data.heat.days.map((d) => (
                  <span key={d.date} style={{ fontSize: 11.5, fontWeight: 600, color: d.date === today ? "var(--kh-peach-d)" : "var(--kh-ink-600)" }}>
                    {SHORT(d.date)} {formatDate(d.date).slice(0, 5)}
                  </span>
                ))}
                <span style={{ fontSize: 12, fontWeight: 600 }}>Whole location</span>
                {data.heat.days.map((d) => <HeatStrip key={d.date} slots={d.location?.slots ?? []} height={14} label={`Location, ${d.date}`} />)}
                {data.classes.map((c) => (
                  <ClassHeatRow key={c.id} name={c.name} days={data.heat.days.map((d) => ({ date: d.date, row: d.classes.find((x) => x.class_id === c.id) ?? null }))} />
                ))}
              </div>
            </div>
            <p style={{ fontSize: 11, color: "var(--kh-ink-400)", margin: "8px 0 0" }}>
              A class counts only staff planned in that class; “whole location” also counts floaters. Hover a cell for the time and reason.
            </p>
          </div>

          {/* Shifts: staff × days */}
          <div className="kh-card" style={{ overflow: "hidden" }}>
            <div className="kh-table-scroll">
              <table className="kh-table" style={{ fontSize: 12, minWidth: 980 }}>
                <thead>
                  <tr>
                    <th style={{ minWidth: 170 }}>Staff</th>
                    {days.map((d) => <th key={d} style={{ color: d === today ? "var(--kh-peach-d)" : undefined }}>{SHORT(d)} {formatDate(d).slice(0, 5)}</th>)}
                    <th>Hours</th>
                  </tr>
                </thead>
                <tbody>
                  {staffRows.map((p) => {
                    const mine = data.shifts.filter((s) => s.user_id === p.id)
                    const minutes = mine.filter((s) => s.status !== "cancelled").reduce((n, s) => n + worked(s), 0)
                    return (
                      <tr key={p.id}>
                        <td>
                          <div style={{ fontWeight: 600, color: "var(--kh-ink-900)" }}>{p.name}</div>
                          <div style={{ fontSize: 11, color: p.qualification_level ? "var(--kh-ink-400)" : "#B07A1A" }}>
                            {p.qualification_level ? QUALIFICATION_LABELS[p.qualification_level] : "Qualification not set"}
                            {p.employment_percentage ? ` · ${p.employment_percentage}%` : ""}
                            {!p.counts_toward_ratio ? " · not in ratio" : ""}
                          </div>
                        </td>
                        {days.map((d) => {
                          const cell = mine.filter((s) => s.date === d)
                          const leave = leaveOn(p.id, d)
                          return (
                            <td key={d} style={{ verticalAlign: "top", padding: 4 }}>
                              <div style={{ display: "grid", gap: 3 }}>
                                {leave && (
                                  <span style={{ fontSize: 10.5, borderRadius: 4, padding: "1px 5px", background: leave.status === "approved" ? "#FDEAEA" : "#FEF3E2", color: leave.status === "approved" ? "#C0392B" : "#B07A1A" }}>
                                    {leave.status === "approved" ? "On leave" : "Leave requested"}
                                  </span>
                                )}
                                {cell.map((s) => (
                                  <button
                                    key={s.id}
                                    type="button"
                                    onClick={() => canEdit && setDraft({ id: s.id, user_id: s.user_id, date: s.date, start: s.start, end: s.end, break_minutes: s.break_minutes, class_id: s.class_id, status: s.status, notes: s.notes ?? "" })}
                                    title={s.notes ?? undefined}
                                    style={{
                                      textAlign: "left", border: "1px solid var(--kh-border)", borderRadius: 6, padding: "3px 6px", fontSize: 11,
                                      cursor: canEdit ? "pointer" : "default", background: s.status === "cancelled" ? "var(--kh-ink-50)" : s.status === "confirmed" ? "var(--kh-sage-bg)" : "var(--kh-paper)",
                                      textDecoration: s.status === "cancelled" ? "line-through" : undefined, color: "var(--kh-ink-800)",
                                    }}
                                  >
                                    <span style={{ fontFamily: "var(--kh-font-mono)" }}>{s.start}–{s.end}</span>
                                    <br />
                                    <span style={{ color: "var(--kh-ink-500)" }}>{s.class_name ?? "Floater"}{s.break_minutes ? ` · ${s.break_minutes}′ break` : ""}</span>
                                  </button>
                                ))}
                                {canEdit && (
                                  <button type="button" aria-label={`Add shift for ${p.name} on ${formatDate(d)}`} onClick={() => newShift(p.id, d)}
                                    style={{ border: "1px dashed var(--kh-border)", background: "none", borderRadius: 6, color: "var(--kh-ink-300)", fontSize: 11, cursor: "pointer", padding: "2px 0" }}>
                                    +
                                  </button>
                                )}
                              </div>
                            </td>
                          )
                        })}
                        <td style={{ fontFamily: "var(--kh-font-mono)", whiteSpace: "nowrap" }}>{(minutes / 60).toFixed(1)} h</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {draft && data && (
        <ShiftModal
          draft={draft}
          locationId={location}
          staff={data.staff}
          classes={data.classes}
          canDelete={canDelete}
          onClose={() => setDraft(null)}
          onSaved={() => { setDraft(null); reload() }}
        />
      )}
      {rulesOpen && (
        <RatioRulesModal
          rules={rules}
          locations={locations}
          canEdit={canEditRules}
          onClose={() => setRulesOpen(false)}
          onSaved={(r) => { setRules(r); setRulesOpen(false); reload() }}
        />
      )}
    </>
  )
}

function ClassHeatRow({ name, days }: { name: string; days: { date: string; row: { status: Parameters<typeof RatioPill>[0]["status"]; slots: { from: number; status: Parameters<typeof RatioPill>[0]["status"]; reason: string | null }[] } | null }[] }) {
  return (
    <>
      <span style={{ fontSize: 12, color: "var(--kh-ink-700)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</span>
      {days.map((d) => <HeatStrip key={d.date} slots={d.row?.slots ?? []} label={`${name}, ${d.date}`} />)}
    </>
  )
}
