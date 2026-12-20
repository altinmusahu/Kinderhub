"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Plus } from "lucide-react"
import { Modal, MBtn, MField, MGrid, MInput, MSelect } from "@/components/ui/Modal"
import { formatDate } from "@/components/ui/helper"
import { CANTONS, SUBSIDY_STATUS_LABELS } from "@/lib/billing/subsidy"
import type { KidSubsidyView, SubsidyProgram } from "@/app/api/modules/subsidies/subsidies.types"
import { amountText } from "@/app/dashboard/kids/[id]/components/SubsidiesTab"
import { ErrorBanner, api, errText, mono } from "./billing-ui"

/** Billing → Subsidies: the programmes (payers) and every child's decisions with warnings. */
export function SubsidiesPanel({ canManage, version }: { canManage: boolean; version: number }) {
  const [programs, setPrograms] = useState<SubsidyProgram[] | null>(null)
  const [subsidies, setSubsidies] = useState<KidSubsidyView[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [own, setOwn] = useState(0)
  const [editing, setEditing] = useState<SubsidyProgram | "new" | null>(null)
  const [onlyWarnings, setOnlyWarnings] = useState(false)

  useEffect(() => {
    let alive = true
    Promise.all([api<SubsidyProgram[]>("/api/subsidy-programs"), api<KidSubsidyView[]>("/api/billing/subsidies?status=pending,approved")])
      .then(([p, s]) => { if (alive) { setPrograms(p); setSubsidies(s); setError(null) } })
      .catch((e) => { if (alive) setError(errText(e)) })
    return () => { alive = false }
  }, [version, own])

  const rows = (subsidies ?? []).filter((s) => !onlyWarnings || s.warnings.length)
  const withWarnings = (subsidies ?? []).filter((s) => s.warnings.length).length

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <ErrorBanner error={error} />
      <div className="kh-card" style={{ overflow: "hidden" }}>
        <div className="kh-card-header">
          <span className="kh-card-title">Programmes</span>
          {canManage && <button type="button" className="kh-btn" onClick={() => setEditing("new")}><Plus size={12} /> Programme</button>}
        </div>
        <div className="kh-table-scroll">
          <table className="kh-table" style={{ width: "100%" }}>
            <thead><tr><th>Name</th><th>Municipality</th><th>Invoices to</th><th /></tr></thead>
            <tbody>
              {(programs ?? []).map((p) => (
                <tr key={p.id}>
                  <td style={{ fontSize: 13, fontWeight: 500 }}>{p.name}</td>
                  <td style={{ fontSize: 12.5 }}>{[p.municipality, p.canton].filter(Boolean).join(", ") || "—"}</td>
                  <td style={{ fontSize: 12.5 }}>{p.payer_name || p.name}{p.payer_address ? <div style={{ fontSize: 11.5, color: "var(--kh-ink-400)" }}>{p.payer_address}</div> : null}</td>
                  <td>{canManage && <button type="button" className="kh-btn" onClick={() => setEditing(p)}>Edit</button>}</td>
                </tr>
              ))}
              {programs && !programs.length && <tr><td colSpan={4} style={{ fontSize: 13, color: "var(--kh-ink-400)" }}>No programmes yet. Add the municipality / voucher programme that pays subsidies.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="kh-card" style={{ overflow: "hidden" }}>
        <div className="kh-card-header">
          <span className="kh-card-title">Children&apos;s subsidies (pending and approved)</span>
          {withWarnings > 0 && (
            <button type="button" className="kh-pill" style={{ cursor: "pointer", color: "#B07A1A", outline: onlyWarnings ? "2px solid var(--kh-peach)" : undefined }} onClick={() => setOnlyWarnings(!onlyWarnings)}>
              ⚠ {withWarnings} care % differs
            </button>
          )}
        </div>
        <div className="kh-table-scroll">
          <table className="kh-table" style={{ width: "100%" }}>
            <thead><tr><th>Child</th><th>Programme</th><th>Period</th><th>Amount</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} style={{ verticalAlign: "top" }}>
                  <td style={{ fontSize: 13, fontWeight: 500 }}>
                    <Link href={`/dashboard/kids/${s.kid_id}?tab=Subsidies`}>{s.kid_name}</Link>
                    {s.warnings.map((w, i) => <div key={i} style={{ fontSize: 11.5, color: "#B07A1A", fontWeight: 400 }}>⚠ {w}</div>)}
                  </td>
                  <td style={{ fontSize: 12.5 }}>{s.program_name}{s.reference_number && <div style={{ ...mono, fontSize: 11.5, color: "var(--kh-ink-400)" }}>ref {s.reference_number}</div>}</td>
                  <td style={{ ...mono, whiteSpace: "nowrap" }}>{formatDate(s.valid_from)} – {s.valid_until ? formatDate(s.valid_until) : "open"}</td>
                  <td style={{ fontSize: 12.5 }}>{amountText(s)}</td>
                  <td style={{ fontSize: 12.5 }}>{SUBSIDY_STATUS_LABELS[s.status]}</td>
                </tr>
              ))}
              {subsidies && !rows.length && <tr><td colSpan={5} style={{ fontSize: 13, color: "var(--kh-ink-400)" }}>No subsidies. Record them on the child&apos;s profile → Subsidies.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {editing && <ProgramModal program={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setOwn((v) => v + 1) }} />}
    </div>
  )
}

function ProgramModal({ program: p, onClose, onSaved }: { program: SubsidyProgram | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    name: p?.name ?? "", municipality: p?.municipality ?? "", canton: p?.canton ?? "", payer_name: p?.payer_name ?? "", payer_address: p?.payer_address ?? "", notes: p?.notes ?? "",
  })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  async function run(fn: () => Promise<unknown>) {
    setBusy(true); setError(null)
    try { await fn(); onSaved() } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  const body = { ...f, canton: f.canton || null }

  return (
    <Modal open onClose={onClose} title={p ? "Edit programme" : "New programme"} sub="Who pays the subsidy: its invoices go to this payer"
      footer={<>{p && <MBtn variant="danger" disabled={busy} onClick={() => confirm(`Delete ${p.name}?`) && run(() => api(`/api/subsidy-programs/${p.id}`, "DELETE"))}>Delete</MBtn>}
        <MBtn variant="ghost" onClick={onClose}>Cancel</MBtn>
        <MBtn disabled={busy || !f.name.trim()} onClick={() => run(() => api(p ? `/api/subsidy-programs/${p.id}` : "/api/subsidy-programs", p ? "PUT" : "POST", body))}>Save</MBtn></>}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <ErrorBanner error={error} />
        <MGrid>
          <MField label="Name" required colSpan={2}><MInput value={f.name} onChange={set("name")} placeholder="e.g. Betreuungsgutscheine Stadt Bern" /></MField>
          <MField label="Municipality" optional><MInput value={f.municipality} onChange={set("municipality")} /></MField>
          <MField label="Canton" optional>
            <MSelect value={f.canton} onChange={set("canton")}>
              <option value="">—</option>
              {CANTONS.map((c) => <option key={c} value={c}>{c}</option>)}
            </MSelect>
          </MField>
          <MField label="Invoice to (name)" optional hint="Empty = the programme name"><MInput value={f.payer_name} onChange={set("payer_name")} /></MField>
          <MField label="Address" optional hint="Street no, postcode city"><MInput value={f.payer_address} onChange={set("payer_address")} /></MField>
          <MField label="Notes" optional colSpan={2}><MInput value={f.notes} onChange={set("notes")} /></MField>
        </MGrid>
      </div>
    </Modal>
  )
}
