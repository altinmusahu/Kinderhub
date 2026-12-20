"use client"

import { useState } from "react"
import { Modal } from "@/components/ui/Modal"
import { STAGE_LABELS, type WaitlistStage } from "@/app/api/modules/waitlist/waitlist.types"
import { WEEKDAY_SHORT, dayValue, BOOKING_DAY_LABELS, type Weekday } from "@/lib/bookings"
import {
  bookingsInCell, pipelineInCell,
  type ForecastBooking, type ForecastMonth, type ForecastPipelineEntry, type ForecastRow,
} from "@/lib/forecast"
import { formatDate } from "@/components/ui/helper"

type Selected = { row: ForecastRow; day: Weekday; month: ForecastMonth }

function tone(places: number, capacity: number) {
  if (capacity <= 0) return { bg: "var(--kh-ink-50)", color: "var(--kh-ink-500)" }
  const r = places / capacity
  if (r >= 1) return { bg: "#FDEAEA", color: "#C0392B" }
  if (r >= 0.85) return { bg: "#FEF3E2", color: "#B07A1A" }
  return { bg: "var(--kh-sage-bg)", color: "var(--kh-sage-d)" }
}

export function ForecastGrid({ months, rows, bookings, pipeline }: {
  months: ForecastMonth[]; rows: ForecastRow[]; bookings: ForecastBooking[]; pipeline: ForecastPipelineEntry[]
}) {
  const [sel, setSel] = useState<Selected | null>(null)

  if (rows.length === 0) {
    return <div className="kh-card" style={{ padding: "40px 24px", textAlign: "center", color: "var(--kh-ink-400)", fontSize: 13 }}>No classes yet.</div>
  }

  return (
    <>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 11.5, color: "var(--kh-ink-500)" }}>
        <span><Swatch {...tone(1, 2)} /> free places</span>
        <span><Swatch {...tone(9, 10)} /> 85%+ booked</span>
        <span><Swatch {...tone(1, 1)} /> full</span>
        <span><b style={{ color: "#2F5E9E" }}>+n</b> offered / contract sent</span>
      </div>
      {rows.map((row) => (
        <div key={row.cls.id} className="kh-card" style={{ overflow: "hidden" }}>
          <div className="kh-card-header">
            <span className="kh-card-title">{row.cls.name}</span>
            <span className="kh-card-meta">{row.cls.capacity} places per day</span>
          </div>
          <div className="kh-table-scroll">
            <table className="kh-table" style={{ fontSize: 12 }}>
              <thead>
                <tr>
                  <th style={{ position: "sticky", left: 0, background: "var(--kh-surface)" }}>Day</th>
                  {months.map((m) => <th key={m.key} style={{ textAlign: "center", whiteSpace: "nowrap" }}>{m.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {row.cls.weekdays.map((day) => (
                  <tr key={day}>
                    <td style={{ position: "sticky", left: 0, background: "var(--kh-surface)", fontWeight: 600 }}>{WEEKDAY_SHORT[day]}</td>
                    {months.map((m) => {
                      const c = row.cells[day]?.[m.key]
                      if (!c) return <td key={m.key} />
                      const t = tone(c.places, c.capacity)
                      return (
                        <td key={m.key} style={{ textAlign: "center", padding: 4 }}>
                          <button
                            type="button"
                            onClick={() => setSel({ row, day, month: m })}
                            aria-label={`${row.cls.name}, ${day}, ${m.label}: ${c.places} of ${c.capacity} booked, ${c.pipeline} in the pipeline`}
                            style={{ border: "none", cursor: "pointer", borderRadius: 6, padding: "4px 6px", minWidth: 52, background: t.bg, color: t.color, fontFamily: "var(--kh-font-mono)", fontSize: 11.5 }}
                          >
                            {c.places}/{c.capacity}
                            {c.pipeline > 0 && <span style={{ color: "#2F5E9E", fontWeight: 700 }}> +{c.pipeline}</span>}
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      {sel && <CellModal sel={sel} bookings={bookings} pipeline={pipeline} onClose={() => setSel(null)} />}
    </>
  )
}

function Swatch({ bg, color }: { bg: string; color: string }) {
  return <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 3, background: bg, border: `1px solid ${color}`, verticalAlign: "middle", marginRight: 4 }} />
}

function CellModal({ sel, bookings, pipeline, onClose }: {
  sel: Selected; bookings: ForecastBooking[]; pipeline: ForecastPipelineEntry[]; onClose: () => void
}) {
  const { row, day, month } = sel
  const booked = bookingsInCell(bookings, row.cls.id, day, month).sort((a, b) => a.kid_name.localeCompare(b.kid_name))
  const coming = pipelineInCell(pipeline, row.cls.id, day, month)
  const cell = row.cells[day]?.[month.key]
  return (
    <Modal open onClose={onClose} title={`${row.cls.name} · ${day}`} sub={`${month.label}: ${cell?.places ?? 0} of ${row.cls.capacity} places at the busiest point`} width={600}>
      <div style={{ padding: "18px 22px", display: "grid", gap: 16 }}>
        <section>
          <h3 style={{ fontSize: 13, margin: "0 0 6px" }}>Booked ({booked.length})</h3>
          {booked.length === 0 ? <p style={{ fontSize: 12.5, color: "var(--kh-ink-400)" }}>No bookings.</p> : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 4 }}>
              {booked.map((b) => (
                <li key={b.booking_id} style={{ fontSize: 12.5, display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <a href={`/dashboard/kids/${b.kid_id}?tab=bookings`} style={{ fontWeight: 600, color: "var(--kh-ink-900)" }}>{b.kid_name || "—"}</a>
                  <span style={{ color: "var(--kh-ink-500)" }}>{BOOKING_DAY_LABELS[dayValue(b.days, day)]}</span>
                  <span style={{ color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)", fontSize: 11.5 }}>
                    {formatDate(b.valid_from)} – {b.valid_until ? formatDate(b.valid_until) : "open"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h3 style={{ fontSize: 13, margin: "0 0 6px" }}>In the pipeline ({coming.length})</h3>
          {coming.length === 0 ? <p style={{ fontSize: 12.5, color: "var(--kh-ink-400)" }}>No offers or sent contracts.</p> : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 4 }}>
              {coming.map((e) => (
                <li key={e.id} style={{ fontSize: 12.5, display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <a href={`/dashboard/enrollment?class=${row.cls.id}`} style={{ fontWeight: 600, color: "var(--kh-ink-900)" }}>{e.kid_name || "—"}</a>
                  <span style={{ color: "#2F5E9E" }}>{STAGE_LABELS[e.stage as WaitlistStage] ?? e.stage}</span>
                  <span style={{ color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)", fontSize: 11.5 }}>
                    {e.desired_start_date ? `from ${formatDate(e.desired_start_date)}` : "start open"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Modal>
  )
}
