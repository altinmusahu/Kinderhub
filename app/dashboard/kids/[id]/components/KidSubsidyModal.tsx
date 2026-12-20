"use client"

import { useState } from "react"
import { Trash2 } from "lucide-react"
import { Modal, MBtn, MDateInput, MField, MGrid, MInput, MSection, MSegmented, MSelect } from "@/components/ui/Modal"
import { AHV_HELPER_TEXT } from "@/lib/identifiers"
import { localToday } from "@/lib/zurich-time"
import { SUBSIDY_AMOUNT_TYPES, SUBSIDY_AMOUNT_TYPE_LABELS, SUBSIDY_STATUSES, SUBSIDY_STATUS_LABELS, type SubsidyAmountType, type SubsidyStatus } from "@/lib/billing/subsidy"
import type { KidSubsidyView, SubsidyFile } from "@/app/api/modules/subsidies/subsidies.types"
import { toDecimal, toMinor } from "@/app/dashboard/billing/components/billing-ui"
import { send } from "./api"

type Props = {
  kidId: string
  subsidy: KidSubsidyView | null
  programs: { id: string; name: string }[]
  bookings: { id: string; label: string; care_percentage: number }[]
  onClose: () => void
  onSaved: () => void
}

const TYPE_OPTIONS = SUBSIDY_AMOUNT_TYPES.map((t) => SUBSIDY_AMOUNT_TYPE_LABELS[t])

export function KidSubsidyModal({ kidId, subsidy: s, programs, bookings, onClose, onSaved }: Props) {
  const [programId, setProgramId] = useState(s?.program_id ?? programs[0]?.id ?? "")
  const [bookingId, setBookingId] = useState(s?.booking_id ?? "")
  const [from, setFrom] = useState(s?.valid_from ?? localToday())
  const [until, setUntil] = useState(s?.valid_until ?? "")
  const [type, setType] = useState<SubsidyAmountType>(s?.amount_type ?? "fixed_month")
  const [amount, setAmount] = useState(s?.amount_minor != null ? toDecimal(s.amount_minor) : "")
  const [percent, setPercent] = useState(s?.percent != null ? String(s.percent) : "")
  const [ref, setRef] = useState(s?.reference_number ?? "")
  const [confirmed, setConfirmed] = useState(s?.confirmed_care_percentage != null ? String(s.confirmed_care_percentage) : "")
  const [status, setStatus] = useState<SubsidyStatus>(s?.status ?? "pending")
  const [files, setFiles] = useState<SubsidyFile[]>(s?.files ?? [])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const amountMinor = toMinor(amount)
  const pct = percent.trim() ? Number(percent.replace(",", ".")) : null
  const conf = confirmed.trim() ? Number(confirmed.replace(",", ".")) : null
  const valid = programId && from && (type === "percentage" ? pct !== null && pct >= 0 && pct <= 100 : amountMinor !== null && amountMinor >= 0)
  const booking = bookings.find((b) => b.id === bookingId)
  const mismatch = conf !== null && (booking ? [booking] : bookings).some((b) => Math.abs(b.care_percentage - conf) > 1e-9)

  async function save() {
    setBusy(true); setError(null)
    const body = {
      program_id: programId, booking_id: bookingId || null, valid_from: from, valid_until: until || null, amount_type: type,
      amount_minor: type === "percentage" ? null : amountMinor, percent: type === "percentage" ? pct : null,
      reference_number: ref || null, confirmed_care_percentage: conf, status,
    }
    const r = await send(s ? `/api/kid-subsidies/${s.id}` : `/api/children/${kidId}/subsidies`, s ? "PUT" : "POST", body)
    setBusy(false)
    if (!r.ok) { setError(r.error); return }
    onSaved()
  }

  async function remove() {
    if (!s || !confirm("Delete this subsidy?")) return
    setBusy(true)
    const r = await send(`/api/kid-subsidies/${s.id}`, "DELETE")
    setBusy(false)
    if (!r.ok) { setError(r.error); return }
    onSaved()
  }

  async function upload(file: File) {
    if (!s) return
    const form = new FormData()
    form.append("file", file)
    setBusy(true)
    const r = await send<SubsidyFile>(`/api/kid-subsidies/${s.id}/files`, "POST", form)
    setBusy(false)
    if (!r.ok || !r.data) { setError(r.error); return }
    setFiles([...files, r.data])
  }

  async function removeFile(f: SubsidyFile) {
    if (!s || !confirm(`Remove ${f.name}?`)) return
    const r = await send(`/api/kid-subsidies/${s.id}/files/${f.id}`, "DELETE")
    if (!r.ok) { setError(r.error); return }
    setFiles(files.filter((x) => x.id !== f.id))
  }

  return (
    <Modal open onClose={onClose} width={640} title={s ? "Edit subsidy" : "Add subsidy"} sub="A decision of a subsidy programme (voucher, municipal subsidy)"
      footer={<>{s && <MBtn variant="danger" disabled={busy} onClick={remove}>Delete</MBtn>}<MBtn variant="ghost" onClick={onClose}>Cancel</MBtn><MBtn disabled={busy || !valid} onClick={save}>Save</MBtn></>}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {error && <div role="alert" style={{ background: "#FDEAEA", color: "#C0392B", borderRadius: 8, padding: "8px 12px", fontSize: 12.5 }}>{error}</div>}
        {!programs.length && <div style={{ fontSize: 12.5, color: "#8A5D12", background: "#FEF3E2", borderRadius: 8, padding: "8px 12px" }}>Add the programme first in Billing → Subsidies.</div>}
        <MGrid>
          <MField label="Programme" required>
            <MSelect value={programId} onChange={(e) => setProgramId(e.target.value)}>
              {programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </MSelect>
          </MField>
          <MField label="Status">
            <MSelect value={status} onChange={(e) => setStatus(e.target.value as SubsidyStatus)}>
              {SUBSIDY_STATUSES.map((x) => <option key={x} value={x}>{SUBSIDY_STATUS_LABELS[x]}</option>)}
            </MSelect>
          </MField>
          <MField label="Valid from" required><MDateInput value={from} onChange={setFrom} /></MField>
          <MField label="Valid until" optional><MDateInput value={until} onChange={setUntil} /></MField>
          <MField label="Booking" colSpan={2} hint="Empty = all of the child's bookings">
            <MSelect value={bookingId} onChange={(e) => setBookingId(e.target.value)}>
              <option value="">All bookings</option>
              {bookings.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
            </MSelect>
          </MField>
        </MGrid>
        <MSection title="Amount" desc="Deducted on the parents' invoice and invoiced to the programme. Only approved subsidies are deducted.">
          <MSegmented options={TYPE_OPTIONS} value={SUBSIDY_AMOUNT_TYPE_LABELS[type]}
            onChange={(v) => setType(SUBSIDY_AMOUNT_TYPES.find((t) => SUBSIDY_AMOUNT_TYPE_LABELS[t] === v) ?? "fixed_month")} />
          <MGrid>
            {type === "percentage"
              ? <MField label="Share of the care fee" required><MInput suf="%" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} /></MField>
              : <MField label={type === "fixed_month" ? "Per full month" : "Per booked day"} required hint={type === "per_day" ? "Half days count 0.5" : "Pro rata when the period or booking covers part of a month"}>
                <MInput pre="CHF" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </MField>}
            <MField label="Confirmed care %" optional hint="From the decision; warned when the booking differs">
              <MInput suf="%" inputMode="decimal" value={confirmed} onChange={(e) => setConfirmed(e.target.value)} />
            </MField>
            <MField label="Reference number" optional hint={AHV_HELPER_TEXT} colSpan={2}><MInput value={ref} onChange={(e) => setRef(e.target.value)} /></MField>
          </MGrid>
          {mismatch && <div style={{ fontSize: 12.5, color: "#B07A1A" }}>⚠ The booked care % differs from the confirmed {conf} %.</div>}
        </MSection>
        {s && (
          <MSection title="Decision letter">
            {files.map((f) => (
              <div key={f.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                {f.url ? <a href={f.url} target="_blank" rel="noreferrer">{f.name}</a> : <span>{f.name}</span>}
                <button type="button" className="kh-btn" aria-label={`Remove ${f.name}`} onClick={() => removeFile(f)} style={{ marginLeft: "auto" }}><Trash2 size={12} /></button>
              </div>
            ))}
            <input type="file" accept="application/pdf,image/*" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = "" }} />
          </MSection>
        )}
        {!s && <div style={{ fontSize: 12, color: "var(--kh-ink-400)" }}>Save first, then attach the decision letter.</div>}
      </div>
    </Modal>
  )
}
