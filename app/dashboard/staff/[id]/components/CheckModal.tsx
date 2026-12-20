"use client"

import { useState } from "react"
import { ShieldCheck } from "lucide-react"
import { MBtn, MDateInput, MField, MGrid, MInput, MSegmented, MSelect, MToggle, Modal } from "@/components/ui/Modal"
import {
  CRIMINAL_RECORD_RESULTS, CRIMINAL_RECORD_RESULT_LABELS, STAFF_CHECK_LABELS, STAFF_CHECK_TYPES, isCriminalRecordType,
  type CriminalRecordResult, type StaffCheckType,
} from "@/lib/staff-compliance"
import type { ComplianceItemView } from "@/app/api/modules/staff_compliance/staff_compliance.types"

export type CheckDraft = {
  id: string | null
  type: StaffCheckType
  title: string
  issued_on: string
  expires_on: string
  verified: boolean
  result: CriminalRecordResult | null
  notes: string
}

export function draftFrom(item: ComplianceItemView): CheckDraft {
  return {
    id: item.id, type: item.type, title: item.title, issued_on: item.issued_on, expires_on: item.expires_on ?? "",
    verified: !!item.verified_at, result: item.result, notes: item.notes ?? "",
  }
}

export function newDraft(type: StaffCheckType = "first_aid"): CheckDraft {
  return { id: null, type, title: "", issued_on: "", expires_on: "", verified: false, result: null, notes: "" }
}

const RESULT_OPTIONS = CRIMINAL_RECORD_RESULTS.map((r) => CRIMINAL_RECORD_RESULT_LABELS[r])

export function CheckModal({ staffId, staffName, draft, onClose, onSaved }: {
  staffId: string
  staffName: string
  draft: CheckDraft
  onClose: () => void
  onSaved: () => void
}) {
  const [d, setD] = useState(draft)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const criminal = isCriminalRecordType(d.type)
  const set = <K extends keyof CheckDraft>(k: K, v: CheckDraft[K]) => setD((x) => ({ ...x, [k]: v }))

  async function save() {
    setSaving(true); setError(null)
    const body = criminal
      ? { issued_on: d.issued_on, expires_on: d.expires_on || null, result: d.result }
      : { title: d.title || null, issued_on: d.issued_on, expires_on: d.expires_on || null, verified: d.verified, notes: d.notes || null }
    const res = await fetch(d.id ? `/api/staff-compliance/${d.id}` : `/api/users/${staffId}/compliance`, {
      method: d.id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(d.id ? body : { type: d.type, ...body }),
    })
    const out = await res.json().catch(() => null)
    setSaving(false)
    if (!res.ok) { setError(out?.error ?? "Could not save the check"); return }
    onSaved()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={d.id ? `Edit ${STAFF_CHECK_LABELS[d.type].toLowerCase()}` : "Record a check"}
      sub={staffName}
      icon={<ShieldCheck size={18} />}
      width={560}
      footer={
        <>
          <MBtn variant="ghost" onClick={onClose}>Cancel</MBtn>
          <MBtn onClick={save} disabled={saving || !d.issued_on || (criminal && !d.result)}>{saving ? "Saving…" : "Save"}</MBtn>
        </>
      }
    >
      {error && <div role="alert" style={{ background: "#FDEAEA", color: "#C0392B", borderRadius: 8, padding: "8px 12px", fontSize: 12.5, marginBottom: 12 }}>{error}</div>}
      {criminal && (
        <div style={{ background: "var(--kh-ink-50)", borderRadius: 8, padding: "10px 12px", fontSize: 12.5, color: "var(--kh-ink-700)", marginBottom: 12, lineHeight: 1.5 }}>
          Look at the original extract, then record only the date, the result and when it is next due.
          <strong> Don&apos;t upload, scan or copy the extract</strong>, and don&apos;t write down any entries. It will be recorded as checked by you.
        </div>
      )}
      <MGrid>
        {!d.id && (
          <MField label="Check" required colSpan={2}>
            <MSelect value={d.type} onChange={(e) => set("type", e.target.value as StaffCheckType)}>
              {STAFF_CHECK_TYPES.map((t) => <option key={t} value={t}>{STAFF_CHECK_LABELS[t]}</option>)}
            </MSelect>
          </MField>
        )}
        {!criminal && (
          <MField label="Title" optional colSpan={2} hint="e.g. the course or the diploma's name">
            <MInput value={d.title} maxLength={120} onChange={(e) => set("title", e.target.value)} placeholder={STAFF_CHECK_LABELS[d.type]} />
          </MField>
        )}
        <MField label={criminal ? "Date of the extract" : "Issued on"} required>
          <MDateInput value={d.issued_on} onChange={(v) => set("issued_on", v)} />
        </MField>
        <MField label={criminal ? "Next due" : "Expires on"} optional hint="Empty = from the renewal rule">
          <MDateInput value={d.expires_on} onChange={(v) => set("expires_on", v)} />
        </MField>
        {criminal ? (
          <MField label="Result" required colSpan={2}>
            <MSegmented
              options={RESULT_OPTIONS}
              value={d.result ? CRIMINAL_RECORD_RESULT_LABELS[d.result] : ""}
              onChange={(v) => set("result", CRIMINAL_RECORD_RESULTS.find((r) => CRIMINAL_RECORD_RESULT_LABELS[r] === v) ?? null)}
            />
          </MField>
        ) : (
          <>
            <MField colSpan={2}>
              <MToggle on={d.verified} title="I have seen the original" desc="Marks the check as verified by you, today." onChange={(v) => set("verified", v)} />
            </MField>
            <MField label="Notes" optional colSpan={2}>
              <MInput value={d.notes} maxLength={1000} onChange={(e) => set("notes", e.target.value)} />
            </MField>
          </>
        )}
      </MGrid>
    </Modal>
  )
}
