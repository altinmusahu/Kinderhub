"use client"

import { formatMinor, parseDecimalToMinor } from "@/lib/billing/money"
import { INVOICE_STATUS_LABELS, type InvoiceStatus } from "@/lib/billing/status"

export const STATUS_STYLE: Record<InvoiceStatus, { bg: string; color: string }> = {
  draft:          { bg: "var(--kh-ink-50)", color: "var(--kh-ink-500)" },
  issued:         { bg: "#FEF3E2", color: "#B07A1A" },
  partially_paid: { bg: "#EAF1FB", color: "#2F6DB5" },
  paid:           { bg: "#E8F5EC", color: "#3A8C50" },
  overdue:        { bg: "#FDEAEA", color: "#C0392B" },
  void:           { bg: "var(--kh-ink-50)", color: "var(--kh-ink-400)" },
}

export function StatusPill({ status, level }: { status: InvoiceStatus; level?: number }) {
  const s = STATUS_STYLE[status]
  return (
    <span className="kh-status-badge" style={{ background: s.bg, color: s.color, whiteSpace: "nowrap" }}>
      <span className="kh-pill-dot" style={{ background: s.color }} />
      {INVOICE_STATUS_LABELS[status]}{level ? ` · R${level}` : ""}
    </span>
  )
}

export const money = (minor: number, currency = "CHF") => formatMinor(minor, currency)
export const mono: React.CSSProperties = { fontFamily: "var(--kh-font-mono)", fontSize: 12.5 }

/** "1'234.50" → 123450; null when empty or not an amount. */
export function toMinor(text: string): number | null {
  if (!text.trim()) return null
  try { return parseDecimalToMinor(text) } catch { return null }
}
export const toDecimal = (minor: number) => (minor / 100).toFixed(2)

export function ErrorBanner({ error }: { error: string | null }) {
  if (!error) return null
  return <div role="alert" style={{ background: "#FDEAEA", color: "#C0392B", borderRadius: 8, padding: "8px 12px", fontSize: 12.5 }}>{error}</div>
}

export function Notice({ children }: { children: React.ReactNode }) {
  return <div style={{ background: "#FEF3E2", color: "#8A5D12", borderRadius: 8, padding: "8px 12px", fontSize: 12.5 }}>{children}</div>
}

/** JSON request; throws the API's error message. */
export async function api<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method, headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.error ?? "Something went wrong")
  return data as T
}

export const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong")
