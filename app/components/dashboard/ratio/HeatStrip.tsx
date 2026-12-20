import { hhmm, SLOT_MINUTES, type RatioStatus } from "@/lib/ratio-engine"

export const RATIO_TONE: Record<RatioStatus, { bg: string; color: string; label: string }> = {
  empty: { bg: "var(--kh-ink-100)", color: "var(--kh-ink-500)", label: "No children" },
  ok: { bg: "#7FA06A", color: "var(--kh-sage-d)", label: "OK" },
  tight: { bg: "#F3B43C", color: "#B07A1A", label: "Tight" },
  breach: { bg: "#C0392B", color: "#C0392B", label: "Breach" },
}

/** 30-minute slots as a row of coloured cells; hover/focus shows the time and why. */
export function HeatStrip({ slots, height = 10, label }: {
  slots: { from: number; status: RatioStatus; reason: string | null }[]
  height?: number
  label?: string
}) {
  if (!slots.length) return <div style={{ height, borderRadius: 3, background: "var(--kh-ink-50)" }} aria-label={label ? `${label}: closed` : "Closed"} />
  return (
    <div role="img" aria-label={label ? `${label}: ${summaryText(slots)}` : summaryText(slots)} style={{ display: "flex", gap: 1, height }}>
      {slots.map((s) => (
        <span
          key={s.from}
          title={`${hhmm(s.from)}–${hhmm(s.from + SLOT_MINUTES)} · ${RATIO_TONE[s.status].label}${s.reason ? ` — ${s.reason}` : ""}`}
          style={{ flex: 1, minWidth: 2, background: RATIO_TONE[s.status].bg, borderRadius: 2, opacity: s.status === "empty" ? 0.6 : 1 }}
        />
      ))}
    </div>
  )
}

function summaryText(slots: { from: number; status: RatioStatus }[]): string {
  const breach = slots.filter((s) => s.status === "breach").map((s) => hhmm(s.from))
  const tight = slots.filter((s) => s.status === "tight").length
  if (breach.length) return `ratio breached at ${breach.slice(0, 4).join(", ")}${breach.length > 4 ? "…" : ""}`
  if (tight) return `${tight} tight half-hours, no breach`
  return "ratio met all day"
}

export function RatioPill({ status, children }: { status: RatioStatus; children?: React.ReactNode }) {
  const t = RATIO_TONE[status]
  return (
    <span className="kh-pill" style={{ background: status === "empty" ? "var(--kh-ink-50)" : `${t.bg}22`, color: t.color }}>
      <span className="kh-pill-dot" style={{ background: t.bg }} />
      {children ?? t.label}
    </span>
  )
}

export function HeatLegend() {
  return (
    <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 11.5, color: "var(--kh-ink-500)" }}>
      {(["ok", "tight", "breach", "empty"] as RatioStatus[]).map((s) => (
        <span key={s} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: RATIO_TONE[s].bg }} /> {RATIO_TONE[s].label}
        </span>
      ))}
    </div>
  )
}
