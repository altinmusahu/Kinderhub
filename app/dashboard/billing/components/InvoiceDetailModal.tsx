"use client"

import { useEffect, useState } from "react"
import { FileText } from "lucide-react"
import { Modal, MBtn, MDateInput, MField, MGrid, MInput, MSelect } from "@/components/ui/Modal"
import { formatDate } from "@/components/ui/helper"
import { localToday } from "@/lib/zurich-time"
import { LINE_TYPE_LABELS } from "@/lib/billing/run"
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, type InvoiceDetail, type PaymentMethod } from "@/app/api/modules/billing/billing.types"
import { ErrorBanner, Notice, StatusPill, api, errText, money, mono, toDecimal, toMinor } from "./billing-ui"

type Props = { id: string | null; onClose: () => void; onChanged: () => void; canEdit: boolean; canManage: boolean; onEditDraft?: (inv: InvoiceDetail) => void }

export function InvoiceDetailModal({ id, onClose, onChanged, canEdit, canManage, onEditDraft }: Props) {
  const [inv, setInv] = useState<InvoiceDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const [pay, setPay] = useState<{ amount: string; date: string; method: PaymentMethod; ref: string } | null>(null)

  useEffect(() => {
    if (!id) return
    let alive = true
    api<InvoiceDetail>(`/api/billing/invoices/${id}`)
      .then((d) => { if (alive) { setInv(d); setError(null) } })
      .catch((e) => { if (alive) setError(errText(e)) })
    return () => { alive = false }
  }, [id, version])

  if (!id) return null
  const loaded = inv && inv.id === id ? inv : null

  async function act(fn: () => Promise<unknown>, close = false) {
    setBusy(true); setError(null); setNotice(null)
    try {
      const out = (await fn()) as { warnings?: string[] } | null
      onChanged()
      if (out?.warnings?.length) { setNotice(out.warnings.join(" ")); if (close) alert(out.warnings.join("\n")) }
      if (close) onClose(); else setVersion((v) => v + 1)
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }

  const payAmount = pay ? toMinor(pay.amount) : null
  const footer = loaded && (
    <>
      {loaded.status === "draft" && canEdit && (
        <>
          <MBtn variant="danger" disabled={busy} onClick={() => confirm("Delete this draft?") && act(() => api(`/api/billing/invoices/${loaded.id}`, "DELETE"), true)}>Delete</MBtn>
          {onEditDraft && <MBtn variant="secondary" disabled={busy} onClick={() => onEditDraft(loaded)}>Edit</MBtn>}
          <MBtn disabled={busy} onClick={() => act(() => api(`/api/billing/invoices/${loaded.id}/issue`, "POST"))}>Issue invoice</MBtn>
        </>
      )}
      {loaded.status !== "draft" && loaded.status !== "void" && (
        <>
          {canManage && loaded.paid_minor === 0 && (
            <MBtn variant="danger" disabled={busy} onClick={() => confirm(`Void ${loaded.invoice_number}? The number stays used.`) && act(() => api(`/api/billing/invoices/${loaded.id}/void`, "POST"))}>Void</MBtn>
          )}
          {loaded.reminder_level > 0 && <a className="kh-btn" href={`/api/billing/invoices/${loaded.id}/pdf?reminder=1`} target="_blank" rel="noreferrer">Reminder PDF</a>}
          <a className="kh-btn" href={`/api/billing/invoices/${loaded.id}/pdf`} target="_blank" rel="noreferrer"><FileText size={13} /> QR-bill PDF</a>
          {canEdit && loaded.open_minor > 0 && !pay && (
            <MBtn disabled={busy} onClick={() => setPay({ amount: toDecimal(loaded.open_minor), date: localToday(), method: "bank_transfer", ref: "" })}>Record payment</MBtn>
          )}
        </>
      )}
    </>
  )

  return (
    <Modal open onClose={onClose} width={720} title={loaded ? (loaded.invoice_number ?? "Draft invoice") : "Invoice"}
      sub={loaded ? `${loaded.family_name ?? "—"}${loaded.period_start ? ` · ${formatDate(loaded.period_start)} – ${formatDate(loaded.period_end)}` : ""}` : undefined}
      footer={footer}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <ErrorBanner error={error} />
        {notice && <Notice>{notice}</Notice>}
        {!loaded && !error && <div style={{ color: "var(--kh-ink-400)", fontSize: 13 }}>Loading…</div>}
        {loaded && (
          <>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 18, fontSize: 12.5, color: "var(--kh-ink-500)" }}>
              <StatusPill status={loaded.display_status} level={loaded.reminder_level} />
              <span>Issued <b style={mono}>{formatDate(loaded.issued_at)}</b></span>
              <span>Due <b style={mono}>{formatDate(loaded.due_date)}</b></span>
              {loaded.qr_reference && <span>Reference <b style={mono}>{loaded.qr_reference}</b></span>}
            </div>
            <div className="kh-table-scroll">
              <table className="kh-table" style={{ width: "100%" }}>
                <thead><tr><th>Line</th><th>Type</th><th style={{ textAlign: "right" }}>Qty</th><th style={{ textAlign: "right" }}>Unit</th><th style={{ textAlign: "right" }}>Amount</th></tr></thead>
                <tbody>
                  {loaded.lines.map((l) => (
                    <tr key={l.id}>
                      <td style={{ fontSize: 13 }}>{l.description}</td>
                      <td style={{ fontSize: 12, color: "var(--kh-ink-500)" }}>{LINE_TYPE_LABELS[l.line_type]}</td>
                      <td style={{ ...mono, textAlign: "right" }}>{Number(l.quantity)}</td>
                      <td style={{ ...mono, textAlign: "right" }}>{money(l.unit_price_minor, loaded.currency)}</td>
                      <td style={{ ...mono, textAlign: "right", fontWeight: 600 }}>{money(l.amount_minor, loaded.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ alignSelf: "flex-end", minWidth: 240, display: "grid", gridTemplateColumns: "1fr auto", gap: "4px 16px", fontSize: 13 }}>
              {loaded.vat_minor !== 0 && <><span>Subtotal</span><span style={mono}>{money(loaded.subtotal_minor, loaded.currency)}</span><span>VAT</span><span style={mono}>{money(loaded.vat_minor, loaded.currency)}</span></>}
              <b>Total</b><b style={mono}>{money(loaded.total_minor, loaded.currency)}</b>
              {loaded.paid_minor > 0 && <><span>Paid</span><span style={mono}>{money(loaded.paid_minor, loaded.currency)}</span><b>Open</b><b style={mono}>{money(loaded.open_minor, loaded.currency)}</b></>}
            </div>

            {loaded.payments.length > 0 && (
              <div>
                <div className="kh-card-title" style={{ marginBottom: 6 }}>Payments</div>
                {loaded.payments.map((p) => (
                  <div key={p.id} style={{ display: "flex", gap: 12, alignItems: "center", padding: "6px 0", borderTop: "1px solid var(--kh-border-soft)", fontSize: 12.5 }}>
                    <span style={mono}>{formatDate(p.paid_at)}</span>
                    <span>{PAYMENT_METHOD_LABELS[p.method]}{p.source !== "manual" ? " · bank file" : ""}</span>
                    <span style={{ ...mono, marginLeft: "auto", fontWeight: 600 }}>{money(p.amount_minor, p.currency)}</span>
                    {canManage && p.source === "manual" && (
                      <button type="button" className="kh-btn" disabled={busy} onClick={() => confirm("Delete this payment?") && act(() => api(`/api/billing/payments/${p.id}`, "DELETE"))}>Delete</button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {pay && (
              <div className="kh-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
                <MGrid cols={3}>
                  <MField label="Amount" required><MInput pre={loaded.currency} inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></MField>
                  <MField label="Paid on" required><MDateInput value={pay.date} onChange={(d) => setPay({ ...pay, date: d })} /></MField>
                  <MField label="Method">
                    <MSelect value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value as PaymentMethod })}>
                      {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
                    </MSelect>
                  </MField>
                </MGrid>
                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                  <MBtn variant="ghost" onClick={() => setPay(null)}>Cancel</MBtn>
                  <MBtn disabled={busy || !payAmount || payAmount <= 0 || !pay.date} onClick={() => act(async () => {
                    await api("/api/billing/payments", "POST", { billing_id: loaded.id, amount_minor: payAmount, paid_at: pay.date, method: pay.method, bank_reference: pay.ref || null })
                    setPay(null)
                  })}>Save payment</MBtn>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
