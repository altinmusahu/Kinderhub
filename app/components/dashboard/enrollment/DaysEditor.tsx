"use client"

import { BOOKING_DAY_LABELS, WEEKDAYS, WEEKDAY_SHORT, type BookingDayValue, type BookingDays, type Weekday } from "@/lib/bookings"

const OPTIONS: { value: BookingDayValue; short: string }[] = [
  { value: "full", short: "Full" },
  { value: "half_am", short: "AM" },
  { value: "half_pm", short: "PM" },
  { value: "none", short: "—" },
]

/**
 * Per-weekday booking picker (full day / morning / afternoon / none). Only the class's opening
 * days are offered; on narrow screens each day wraps onto its own row.
 */
export function DaysEditor({ value, onChange, weekdays, disabled }: {
  value: BookingDays
  onChange: (days: BookingDays) => void
  weekdays?: readonly Weekday[]
  disabled?: boolean
}) {
  const days = weekdays && weekdays.length ? weekdays : WEEKDAYS.slice(0, 5)
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
      {days.map((d) => {
        const current = value[d] ?? "none"
        return (
          <div key={d} role="group" aria-label={d} style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: "var(--kh-ink-600)", fontFamily: "var(--kh-font-mono)" }}>{WEEKDAY_SHORT[d]}</span>
            <div style={{ display: "inline-flex", border: "1px solid var(--kh-border)", borderRadius: 8, overflow: "hidden" }}>
              {OPTIONS.map((o) => {
                const on = current === o.value
                return (
                  <button
                    key={o.value}
                    type="button"
                    disabled={disabled}
                    title={`${d}: ${BOOKING_DAY_LABELS[o.value]}`}
                    aria-pressed={on}
                    onClick={() => onChange({ ...value, [d]: o.value })}
                    style={{
                      padding: "5px 7px", fontSize: 11, border: "none", cursor: disabled ? "default" : "pointer",
                      background: on ? (o.value === "none" ? "var(--kh-ink-100)" : "var(--kh-peach)") : "var(--kh-paper)",
                      color: on ? (o.value === "none" ? "var(--kh-ink-700)" : "#fff") : "var(--kh-ink-500)",
                      fontWeight: on ? 600 : 400,
                    }}
                  >
                    {o.short}
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}
