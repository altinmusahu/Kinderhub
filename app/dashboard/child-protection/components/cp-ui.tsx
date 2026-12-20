"use client"

import { CONCERN_STATUS_LABELS, type ConcernStatus } from "@/lib/child-protection"

export const STATUS_STYLE: Record<ConcernStatus, { bg: string; color: string }> = {
  open:                   { bg: "#FDEAEA", color: "#C0392B" },
  monitoring:             { bg: "#FEF3E2", color: "#B07A1A" },
  discussed_with_parents: { bg: "#EAF1FB", color: "#2F6DB5" },
  reported_to_kesb:       { bg: "#F1EAFB", color: "#6B3FB5" },
  closed:                 { bg: "var(--kh-ink-50)", color: "var(--kh-ink-500)" },
}

export function ConcernStatusPill({ status }: { status: ConcernStatus }) {
  const s = STATUS_STYLE[status]
  return (
    <span className="kh-status-badge" style={{ background: s.bg, color: s.color, whiteSpace: "nowrap" }}>
      <span className="kh-pill-dot" style={{ background: s.color }} />
      {CONCERN_STATUS_LABELS[status]}
    </span>
  )
}

export function ErrorBanner({ error }: { error: string | null }) {
  if (!error) return null
  return <div role="alert" style={{ background: "#FDEAEA", color: "#C0392B", borderRadius: 8, padding: "8px 12px", fontSize: 12.5 }}>{error}</div>
}

export function Notice({ children, tone = "warn" }: { children: React.ReactNode; tone?: "warn" | "info" }) {
  const s = tone === "warn" ? { background: "#FEF3E2", color: "#8A5D12" } : { background: "#EAF1FB", color: "#2F5A8F" }
  return <div style={{ ...s, borderRadius: 8, padding: "9px 12px", fontSize: 12.5, lineHeight: 1.5 }}>{children}</div>
}

/** JSON (or FormData) request; throws the API's error message. */
export async function api<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const isForm = typeof FormData !== "undefined" && body instanceof FormData
  const res = await fetch(url, {
    method,
    headers: body === undefined || isForm ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
    cache: "no-store",
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.error ?? "Something went wrong")
  return data as T
}

export const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong")

/** Today as yyyy-mm-dd and the current time as hh:mm, in the browser's time zone. */
export function nowParts(): { date: string; time: string } {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, "0")
  return { date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: `${p(d.getHours())}:${p(d.getMinutes())}` }
}

/** Local date + time → ISO with offset (what the API expects); null when incomplete. */
export function toIso(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null
  const d = new Date(`${date}T${time}:00`)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

export function MTextarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      rows={4}
      {...props}
      style={{
        padding: "9px 11px", border: "1px solid var(--kh-border)", borderRadius: 9, background: "var(--kh-bg)",
        fontSize: 13, color: "var(--kh-ink-900)", fontFamily: "inherit", outline: "none", width: "100%",
        resize: "vertical", lineHeight: 1.5, ...props.style,
      }}
    />
  )
}

export function MTimeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      type="time" value={value} onChange={(e) => onChange(e.target.value)}
      style={{
        padding: "8px 11px", border: "1px solid var(--kh-border)", borderRadius: 9, background: "var(--kh-bg)",
        fontSize: 13, color: "var(--kh-ink-900)", fontFamily: "inherit", outline: "none", width: "100%",
      }}
    />
  )
}

export const label: React.CSSProperties = {
  fontSize: 10, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)", textTransform: "uppercase", letterSpacing: ".06em",
}
