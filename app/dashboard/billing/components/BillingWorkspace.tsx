"use client"

import { useEffect, useState } from "react"
import { CalendarRange, Download, Landmark, Plus, Settings } from "lucide-react"
import { DataTable, type Column } from "@/app/components/dashboard/DataTable"
import { Modal, MBtn, MDateInput, MField, MGrid } from "@/components/ui/Modal"
import { formatDate } from "@/components/ui/helper"
import { localToday } from "@/lib/zurich-time"
import { INVOICE_STATUS_LABELS, type InvoiceStatus } from "@/lib/billing/status"
import { TARIFF_UNIT_LABELS } from "@/lib/billing/run"
import type { InvoiceDetail, InvoiceListItem, Tariff } from "@/app/api/modules/billing/billing.types"
import type { QueueItem } from "@/app/api/modules/billing/billing-payments.service"
import { BankImportModal } from "./BankImportModal"
import { BillingSettingsModal } from "./BillingSettingsModal"
import { InvoiceDetailModal } from "./InvoiceDetailModal"
import { InvoiceFormModal } from "./InvoiceFormModal"
import { RunModal } from "./RunModal"
import { SubsidiesPanel } from "./SubsidiesPanel"
import { TariffModal } from "./TariffModal"
import { ErrorBanner, Notice, StatusPill, api, errText, money, mono } from "./billing-ui"

const TABS = ["Invoices", "Bank payments", "Tariffs", "Subsidies"] as const
type Tab = typeof TABS[number]
const FILTERS: ("all" | InvoiceStatus)[] = ["all", "draft", "issued", "overdue", "partially_paid", "paid", "void"]

export function BillingWorkspace({ canEdit, canManage }: { canEdit: boolean; canManage: boolean }) {
  const [tab, setTab] = useState<Tab>("Invoices")
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all")
  const [invoices, setInvoices] = useState<InvoiceListItem[] | null>(null)
  const [queue, setQueue] = useState<QueueItem[] | null>(null)
  const [tariffs, setTariffs] = useState<(Tariff & { currency: string })[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const refresh = () => setVersion((v) => v + 1)

  const [detail, setDetail] = useState<string | null>(null)
  const [form, setForm] = useState<{ draft: InvoiceDetail | null } | null>(null)
  const [runOpen, setRunOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [tariff, setTariff] = useState<Tariff | "new" | null>(null)
  const [matching, setMatching] = useState<string | null>(null)

  useEffect(() => {
    if (tab === "Subsidies") return
    let alive = true
    const url = tab === "Invoices" ? "/api/billing/invoices" : tab === "Bank payments" ? "/api/billing/payments?queue=1" : "/api/billing/tariffs"
    api<unknown>(url)
      .then((d) => {
        if (!alive) return
        setError(null)
        if (tab === "Invoices") setInvoices(d as InvoiceListItem[])
        else if (tab === "Bank payments") setQueue(d as QueueItem[])
        else setTariffs(d as (Tariff & { currency: string })[])
      })
      .catch((e) => { if (alive) setError(errText(e)) })
    return () => { alive = false }
  }, [tab, version])

  async function match(paymentId: string, body: { billing_id: string | null; family_id: string | null }) {
    setMatching(paymentId)
    try { await api(`/api/billing/payments/${paymentId}`, "PATCH", body); refresh() } catch (e) { setError(errText(e)) } finally { setMatching(null) }
  }

  const rows = (invoices ?? []).filter((i) => filter === "all" || i.display_status === filter)
  const counts = (invoices ?? []).reduce<Record<string, number>>((c, i) => ({ ...c, [i.display_status]: (c[i.display_status] ?? 0) + 1 }), {})

  const columns: Column<InvoiceListItem>[] = [
    {
      key: "no", header: "Invoice",
      cell: (i) => <button type="button" onClick={() => setDetail(i.id)} style={{ ...mono, background: "none", border: 0, padding: 0, cursor: "pointer", color: "var(--kh-ink-800)", textDecoration: "underline", textUnderlineOffset: 3 }}>{i.invoice_number ?? "Draft"}</button>,
    },
    { key: "family", header: "Family", cell: (i) => <span style={{ fontSize: 13, fontWeight: 500, color: "var(--kh-ink-800)" }}>{i.family_name ?? "—"}</span> },
    { key: "period", header: "Period", cellStyle: { fontSize: 12, color: "var(--kh-ink-500)", whiteSpace: "nowrap" }, cell: (i) => (i.period_start ? `${formatDate(i.period_start)} – ${formatDate(i.period_end)}` : "—") },
    { key: "total", header: "Total", headerStyle: { textAlign: "right" }, cellStyle: { ...mono, textAlign: "right", fontWeight: 600, whiteSpace: "nowrap" }, cell: (i) => money(i.total_minor, i.currency) },
    { key: "open", header: "Open", headerStyle: { textAlign: "right" }, cellStyle: { ...mono, textAlign: "right", whiteSpace: "nowrap" }, cell: (i) => (i.open_minor > 0 ? money(i.open_minor, i.currency) : "—") },
    { key: "status", header: "Status", cell: (i) => <StatusPill status={i.display_status} level={i.reminder_level} /> },
    { key: "due", header: "Due", cellStyle: { ...mono, fontSize: 12, color: "var(--kh-ink-400)" }, cell: (i) => formatDate(i.due_date) },
  ]

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <div className="kh-tabs" role="tablist" style={{ overflowX: "auto" }}>
          {TABS.map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} className={`kh-tab${tab === t ? " kh-tab--active" : ""}`} onClick={() => setTab(t)}>{t}</button>)}
        </div>
        <div style={{ marginLeft: "auto", display: "flex", flexWrap: "wrap", gap: 6 }}>
          {canEdit && <button type="button" className="kh-btn" onClick={() => setRunOpen(true)}><CalendarRange size={13} /> Monthly run</button>}
          {canEdit && <button type="button" className="kh-btn" onClick={() => setImportOpen(true)}><Landmark size={13} /> Bank file</button>}
          {canManage && <button type="button" className="kh-btn" onClick={() => setExportOpen(true)}><Download size={13} /> Export</button>}
          <button type="button" className="kh-btn" onClick={() => setSettingsOpen(true)}><Settings size={13} /> Settings</button>
          {canEdit && <button type="button" className="kh-btn kh-btn--primary" onClick={() => setForm({ draft: null })}><Plus size={13} /> New invoice</button>}
        </div>
      </div>

      <ErrorBanner error={error} />

      {tab === "Invoices" && (
        <>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {FILTERS.map((f) => (
              <button key={f} type="button" className="kh-pill" onClick={() => setFilter(f)}
                style={{ cursor: "pointer", outline: filter === f ? "2px solid var(--kh-peach)" : undefined }}>
                {f === "all" ? "All" : INVOICE_STATUS_LABELS[f]} {f === "all" ? invoices?.length ?? "" : counts[f] ?? 0}
              </button>
            ))}
          </div>
          <div className="kh-table-scroll">
            <DataTable columns={columns} rows={rows} getRowKey={(i) => i.id} title="Invoices"
              meta={invoices ? `${rows.length} shown` : "Loading…"} />
          </div>
          {invoices && invoices.length === 0 && <Notice>No invoices yet. Start with Settings (IBAN, creditor) and Tariffs, then the monthly run.</Notice>}
        </>
      )}

      {tab === "Bank payments" && (
        <div className="kh-card" style={{ overflow: "hidden" }}>
          <div className="kh-card-header"><span className="kh-card-title">To match by hand</span><span style={{ fontSize: 12, color: "var(--kh-ink-400)" }}>{queue ? `${queue.length} payments` : "Loading…"}</span></div>
          <div className="kh-table-scroll">
            <table className="kh-table" style={{ width: "100%" }}>
              <thead><tr><th>Booked</th><th>Payer / text</th><th>Reference</th><th style={{ textAlign: "right" }}>Amount</th><th>Match</th></tr></thead>
              <tbody>
                {(queue ?? []).map((p) => (
                  <tr key={p.id}>
                    <td style={mono}>{formatDate(p.paid_at)}</td>
                    <td style={{ fontSize: 12.5 }}>{p.payer_name ?? "—"}</td>
                    <td style={{ ...mono, fontSize: 11.5 }}>{p.bank_reference ?? "—"}</td>
                    <td style={{ ...mono, textAlign: "right", fontWeight: 600 }}>{money(p.amount_minor, p.currency)}</td>
                    <td>
                      {canEdit ? (
                        <select className="kh-input" disabled={matching === p.id} defaultValue="" aria-label="Book on invoice"
                          onChange={(e) => e.target.value && match(p.id, { billing_id: e.target.value, family_id: null })}
                          style={{ fontSize: 12, padding: "5px 8px", border: "1px solid var(--kh-border)", borderRadius: 6, maxWidth: 260 }}>
                          <option value="">{p.suggestions.length ? "Same amount open on…" : "Choose invoice…"}</option>
                          {p.suggestions.map((s) => <option key={s.id} value={s.id}>{s.invoice_number} · {s.family_name ?? "—"}</option>)}
                          {(invoices ?? []).filter((i) => i.open_minor > 0 && i.currency === p.currency && !p.suggestions.some((s) => s.id === i.id)).slice(0, 200).map((i) => (
                            <option key={i.id} value={i.id}>{i.invoice_number} · {i.family_name ?? "—"} · {money(i.open_minor, i.currency)}</option>
                          ))}
                        </select>
                      ) : "—"}
                    </td>
                  </tr>
                ))}
                {queue && queue.length === 0 && <tr><td colSpan={5} style={{ fontSize: 13, color: "var(--kh-ink-400)" }}>Nothing to match. Import a camt.054 / camt.053 file with “Bank file”.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "Tariffs" && (
        <div className="kh-card" style={{ overflow: "hidden" }}>
          <div className="kh-card-header">
            <span className="kh-card-title">Tariffs</span>
            {canManage && <button type="button" className="kh-btn" onClick={() => setTariff("new")}><Plus size={12} /> Tariff</button>}
          </div>
          <div className="kh-table-scroll">
            <table className="kh-table" style={{ width: "100%" }}>
              <thead><tr><th>Name</th><th>Price</th><th>Valid</th><th>Age</th><th /></tr></thead>
              <tbody>
                {(tariffs ?? []).map((t) => (
                  <tr key={t.id}>
                    <td style={{ fontSize: 13, fontWeight: 500 }}>{t.name}</td>
                    <td style={{ fontSize: 12.5 }}>
                      <span style={{ ...mono, color: t.price_minor === 0 ? "#C0392B" : undefined }}>{money(t.price_minor, t.currency)}</span> {TARIFF_UNIT_LABELS[t.unit]}
                      {t.price_minor === 0 && <div style={{ fontSize: 11.5, color: "#C0392B" }}>Set a price (migrated from a family plan)</div>}
                    </td>
                    <td style={{ ...mono, fontSize: 12 }}>{formatDate(t.valid_from)} – {t.valid_until ? formatDate(t.valid_until) : "open"}</td>
                    <td style={{ fontSize: 12 }}>{t.age_band ? `${t.age_band.min_months}–${t.age_band.max_months ?? "…"} months` : "All"}</td>
                    <td>{canManage && <button type="button" className="kh-btn" onClick={() => setTariff(t)}>Edit</button>}</td>
                  </tr>
                ))}
                {tariffs && tariffs.length === 0 && <tr><td colSpan={5} style={{ fontSize: 13, color: "var(--kh-ink-400)" }}>No tariffs yet. Children with a signed contract fee are billed from the contract.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "Subsidies" && <SubsidiesPanel canManage={canManage} version={version} />}

      <InvoiceDetailModal id={detail} onClose={() => setDetail(null)} onChanged={refresh} canEdit={canEdit} canManage={canManage}
        onEditDraft={(inv) => { setDetail(null); setForm({ draft: inv }) }} />
      {form && <InvoiceFormModal key={form.draft?.id ?? "new"} open draft={form.draft} onClose={() => setForm(null)} onSaved={(id) => { setForm(null); refresh(); setDetail(id) }} />}
      <RunModal open={runOpen} onClose={() => setRunOpen(false)} onChanged={refresh} />
      <BankImportModal open={importOpen} onClose={() => setImportOpen(false)} onImported={() => { refresh() }} />
      <BillingSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} canManage={canManage} />
      {tariff && <TariffModal tariff={tariff} onClose={() => setTariff(null)} onSaved={() => { setTariff(null); refresh() }} />}
      {exportOpen && <ExportModal onClose={() => setExportOpen(false)} />}
    </div>
  )
}

function ExportModal({ onClose }: { onClose: () => void }) {
  const today = localToday()
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`)
  const [to, setTo] = useState(today)
  return (
    <Modal open onClose={onClose} title="Accounting export" sub="Journal (CSV, semicolon): invoices, voids and payments in the period"
      footer={<><MBtn variant="ghost" onClick={onClose}>Cancel</MBtn><a className="kh-btn kh-btn--primary" href={`/api/billing/export?from=${from}&to=${to}`} onClick={() => setTimeout(onClose, 300)}>Download CSV</a></>}>
      <MGrid>
        <MField label="From"><MDateInput value={from} onChange={setFrom} /></MField>
        <MField label="To"><MDateInput value={to} onChange={setTo} /></MField>
      </MGrid>
    </Modal>
  )
}
