"use client"

import Link from "next/link"
import type { PipelineEntry } from "@/app/api/modules/waitlist/waitlist.types"
import { StagePill, ScoreBadge } from "@/app/components/dashboard/enrollment/badges"
import { describeDays, WEEKDAY_SHORT, type Weekday } from "@/lib/bookings"
import { formatAge, formatDate, initials } from "@/components/ui/helper"

export type WeekdayOccupancy = { day: Weekday; places: number; capacity: number }

/**
 * The class's slice of the enrollment pipeline (open stages, highest priority first). Managed on
 * /dashboard/enrollment; this tab only shows it, plus today's places per weekday.
 */
export default function WaitlistTable({ classId, entries, occupancy, canOpenEnrollment }: {
  classId: string
  entries: PipelineEntry[]
  occupancy: WeekdayOccupancy[]
  canOpenEnrollment: boolean
}) {
  return (
    <div className="kh-card" style={{ overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, padding: "14px 16px 10px", borderBottom: "1px solid var(--kh-ink-100)" }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--kh-ink-800)" }}>Waitlist</span>
        <span style={{ fontSize: 11, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)" }}>{entries.length} open</span>
        {canOpenEnrollment && (
          <Link href={`/dashboard/enrollment?class=${classId}`} className="kh-btn" style={{ marginLeft: "auto", fontSize: 11.5, padding: "4px 10px" }}>
            Manage in Enrollment →
          </Link>
        )}
      </div>

      {occupancy.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "10px 16px", borderBottom: "1px solid var(--kh-ink-100)" }} aria-label="Places taken today by weekday">
          {occupancy.map((o) => {
            const full = o.places >= o.capacity
            return (
              <span key={o.day} title={`${o.day}: ${o.places} of ${o.capacity} places booked`} style={{
                fontSize: 11, fontFamily: "var(--kh-font-mono)", padding: "2px 8px", borderRadius: 999,
                background: full ? "#FDEAEA" : "var(--kh-sage-bg)", color: full ? "#C0392B" : "var(--kh-sage-d)",
              }}>
                {WEEKDAY_SHORT[o.day]} {o.places}/{o.capacity}
              </span>
            )
          })}
        </div>
      )}

      {entries.length === 0 ? (
        <div style={{ padding: "28px 16px", textAlign: "center", fontSize: 13, color: "var(--kh-ink-400)" }}>
          No open enquiries for this class.
        </div>
      ) : (
        <div className="kh-table-scroll">
          <table className="kh-table" style={{ fontSize: 12.5 }}>
            <thead>
              <tr><th>#</th><th>Child</th><th>Stage</th><th>Score</th><th>Start</th><th>Days</th><th>Age</th></tr>
            </thead>
            <tbody>
              {entries.map((e, i) => (
                <tr key={e.id}>
                  <td style={{ fontFamily: "var(--kh-font-mono)", fontSize: 11, color: "var(--kh-ink-400)" }}>#{i + 1}</td>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                      <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 26, height: 26, borderRadius: 7, flexShrink: 0, background: "var(--kh-peach-bg)", color: "var(--kh-peach-d)", fontSize: 10, fontWeight: 700 }}>
                        {initials(e.firstname, e.lastname)}
                      </span>
                      <span style={{ fontWeight: 600, color: "var(--kh-ink-900)" }}>{e.firstname} {e.lastname}</span>
                    </div>
                  </td>
                  <td><StagePill stage={e.stage} /></td>
                  <td><ScoreBadge score={e.priority.total} title={e.priority.parts.map((p) => `${p.label}: ${p.points}`).join(" · ")} /></td>
                  <td style={{ fontFamily: "var(--kh-font-mono)", fontSize: 11.5 }}>{formatDate(e.desired_start_date)}</td>
                  <td style={{ fontFamily: "var(--kh-font-mono)", fontSize: 11.5 }}>{e.desired_days ? describeDays(e.desired_days) || "—" : "—"}</td>
                  <td style={{ fontFamily: "var(--kh-font-mono)", fontSize: 11.5 }}>{formatAge(e.date_of_birth)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
