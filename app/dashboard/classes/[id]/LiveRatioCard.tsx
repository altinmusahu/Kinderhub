"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { HeatStrip, RatioPill, RATIO_TONE } from "@/app/components/dashboard/ratio/HeatStrip"
import { hhmm, QUALIFICATION_LABELS, SLOT_MINUTES, type Qualification, type RatioStatus } from "@/lib/ratio-engine"

type Slot = { from: number; to: number; children: number; required: number; staff: number; qualified: number; status: RatioStatus; reason: string | null }
type RatioResponse =
  | { closed: true }
  | {
      closed?: false
      mode: "planned" | "actual" | "live"
      opens: number
      closes: number
      slots: Slot[]
      current: Slot | null
      summary: { status: RatioStatus; breach_minutes: number; tight_minutes: number; worst: Slot | null }
      staff: { user_id: string; name: string; qualification: string | null; counts_toward_ratio: boolean; start: string; end: string }[]
    }

const REFRESH_MS = 5 * 60 * 1000

/** Today's ratio for one class: the current half hour, the day's strip and who's on shift. */
export function LiveRatioCard({ classId, canViewRoster }: { classId: string; canViewRoster: boolean }) {
  const [data, setData] = useState<RatioResponse | null>(null)
  const [error, setError] = useState(false)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), REFRESH_MS)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    let alive = true
    fetch(`/api/classes/${classId}/ratio`)
      .then(async (res) => {
        const body = await res.json().catch(() => null)
        if (!alive) return
        if (!res.ok) { setError(true); return }
        setError(false)
        setData(body)
      })
      .catch(() => { if (alive) setError(true) })
    return () => { alive = false }
  }, [classId, tick])

  if (error) return null
  if (!data) return <div className="kh-card" style={{ padding: "12px 16px", marginTop: 12, fontSize: 12, color: "var(--kh-ink-400)" }}>Loading ratio…</div>
  if (data.closed) {
    return <div className="kh-card" style={{ padding: "12px 16px", marginTop: 12, fontSize: 12.5, color: "var(--kh-ink-500)" }}>Ratio: the class is closed today.</div>
  }

  const cur = data.current
  const status: RatioStatus = cur?.status ?? "empty"
  return (
    <div className="kh-card" style={{ padding: "14px 16px", marginTop: 12, display: "grid", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontSize: 10.5, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)", textTransform: "uppercase", letterSpacing: ".06em" }}>
          Ratio now
        </span>
        <RatioPill status={status}>
          {cur ? `${RATIO_TONE[status].label} · ${hhmm(cur.from)}–${hhmm(cur.from + SLOT_MINUTES)}` : "Outside opening hours"}
        </RatioPill>
        {cur && (
          <span style={{ fontSize: 12.5, color: "var(--kh-ink-700)" }}>
            {cur.children} {cur.children === 1 ? "child" : "children"} · {cur.required} staff needed · {cur.staff} on the floor
          </span>
        )}
        {canViewRoster && <Link href="/dashboard/staff/roster" style={{ marginLeft: "auto", fontSize: 12, color: "var(--kh-peach-d)" }}>Roster →</Link>}
      </div>
      {cur?.reason && <div style={{ fontSize: 12, color: RATIO_TONE[status].color }}>{cur.reason}</div>}
      <div>
        <HeatStrip slots={data.slots} height={12} label="Today" />
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, color: "var(--kh-ink-400)", marginTop: 3, fontFamily: "var(--kh-font-mono)" }}>
          <span>{hhmm(data.opens)}</span>
          <span>{data.mode === "live" ? "check-ins so far, bookings after now" : data.mode === "actual" ? "check-ins" : "bookings"}</span>
          <span>{hhmm(data.closes)}</span>
        </div>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {data.staff.length === 0 && <span style={{ fontSize: 12, color: "#B07A1A" }}>No one is on shift in this class today.</span>}
        {data.staff.map((s) => (
          <span key={`${s.user_id}-${s.start}`} className="kh-pill" style={{ background: "var(--kh-ink-50)", color: "var(--kh-ink-700)", opacity: s.counts_toward_ratio ? 1 : 0.6 }}>
            {s.name} · {s.start}–{s.end}
            {s.qualification ? ` · ${QUALIFICATION_LABELS[s.qualification as Qualification] ?? s.qualification}` : ""}
            {!s.counts_toward_ratio ? " · not in ratio" : ""}
          </span>
        ))}
      </div>
    </div>
  )
}
