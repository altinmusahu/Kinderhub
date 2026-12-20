"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { formatDate } from "@/components/ui/helper"
import { PAYMENT_METHOD_LABELS, type FamilyBilling } from "@/app/api/modules/billing/billing.types"
import { ErrorBanner, StatusPill, api, errText, money, mono } from "@/app/dashboard/billing/components/billing-ui"
import { InvoiceDetailModal } from "@/app/dashboard/billing/components/InvoiceDetailModal"

/** Family profile → Billing: balance, invoices (open the detail / QR-bill), payments. */
export function FamilyBillingTab({ familyId, canEdit, canManage }: { familyId: string; canEdit: boolean; canManage: boolean }) {
  const [data, setData] = useState<FamilyBilling | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [detail, setDetail] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    api<FamilyBilling>(`/api/families/${familyId}/billing`)
      .then((d) => { if (alive) { setData(d); setError(null) } })
      .catch((e) => { if (alive) setError(errText(e)) })
    return () => { alive = false }
  }, [familyId, version])

  if (error) return <ErrorBanner error={error} />
  if (!data) return <div style={{ fontSize: 13, color: "var(--kh-ink-400)" }}>Loading…</div>
  const open = data.invoices.filter((i) => i.open_minor > 0)

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="kh-kpi-strip">
        {[
          ["Balance", money(data.balance_minor, data.currency), data.balance_minor > 0 ? "#C0392B" : data.balance_minor < 0 ? "#3A8C50" : undefined],
          ["Open invoices", String(open.length), undefined],
          ["Invoices", String(data.invoices.filter((i) => i.status !== "draft").length), undefined],
        ].map(([label, value, color]) => (
          <div key={label} className="kh-card kh-stat-card">
            <div className="kh-stat-label">{label}</div>
            <div className="kh-stat-value" style={{ color }}>{value}</div>
            {label === "Balance" && data.balance_minor < 0 && <div style={{ fontSize: 11.5, color: "var(--kh-ink-400)" }}>Credit in the family&apos;s favour</div>}
          </div>
        ))}
      </div>

      <div className="kh-card" style={{ overflow: "hidden" }}>
        <div className="kh-card-header"><span className="kh-card-title">Invoices</span><Link href="/dashboard/billing" style={{ fontSize: 12 }}>Billing →</Link></div>
        <div className="kh-table-scroll">
          <table className="kh-table" style={{ width: "100%" }}>
            <thead><tr><th>Invoice</th><th>Period</th><th style={{ textAlign: "right" }}>Total</th><th style={{ textAlign: "right" }}>Open</th><th>Status</th><th>Due</th></tr></thead>
            <tbody>
              {data.invoices.map((i) => (
                <tr key={i.id}>
                  <td><button type="button" onClick={() => setDetail(i.id)} style={{ ...mono, background: "none", border: 0, padding: 0, cursor: "pointer", textDecoration: "underline", textUnderlineOffset: 3 }}>{i.invoice_number ?? "Draft"}</button></td>
                  <td style={{ fontSize: 12, whiteSpace: "nowrap" }}>{i.period_start ? `${formatDate(i.period_start)} – ${formatDate(i.period_end)}` : "—"}</td>
                  <td style={{ ...mono, textAlign: "right" }}>{money(i.total_minor, i.currency)}</td>
                  <td style={{ ...mono, textAlign: "right" }}>{i.open_minor > 0 ? money(i.open_minor, i.currency) : "—"}</td>
                  <td><StatusPill status={i.display_status} level={i.reminder_level} /></td>
                  <td style={{ ...mono, fontSize: 12 }}>{formatDate(i.due_date)}</td>
                </tr>
              ))}
              {data.invoices.length === 0 && <tr><td colSpan={6} style={{ fontSize: 13, color: "var(--kh-ink-400)" }}>No invoices yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="kh-card" style={{ overflow: "hidden" }}>
        <div className="kh-card-header"><span className="kh-card-title">Payments</span></div>
        <div className="kh-table-scroll">
          <table className="kh-table" style={{ width: "100%" }}>
            <thead><tr><th>Date</th><th>Invoice</th><th>Method</th><th style={{ textAlign: "right" }}>Amount</th></tr></thead>
            <tbody>
              {data.payments.map((p) => (
                <tr key={p.id}>
                  <td style={mono}>{formatDate(p.paid_at)}</td>
                  <td style={mono}>{p.invoice_number ?? "Credit on account"}</td>
                  <td style={{ fontSize: 12.5 }}>{PAYMENT_METHOD_LABELS[p.method]}</td>
                  <td style={{ ...mono, textAlign: "right", fontWeight: 600 }}>{money(p.amount_minor, p.currency)}</td>
                </tr>
              ))}
              {data.payments.length === 0 && <tr><td colSpan={4} style={{ fontSize: 13, color: "var(--kh-ink-400)" }}>No payments yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <InvoiceDetailModal id={detail} onClose={() => setDetail(null)} onChanged={() => setVersion((v) => v + 1)} canEdit={canEdit} canManage={canManage} />
    </div>
  )
}
