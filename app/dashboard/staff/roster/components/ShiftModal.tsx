"use client"

import { useState } from "react"
import { CalendarClock } from "lucide-react"
import { MBtn, MDateInput, MField, MGrid, MInput, MSelect, MSegmented, Modal } from "@/components/ui/Modal"
import { QUALIFICATION_LABELS } from "@/lib/ratio-engine"
import { SHIFT_STATUSES, SHIFT_STATUS_LABELS, type RosterStaff, type ShiftStatus } from "@/app/api/modules/staff_shifts/staff_shifts.types"

export type ShiftDraft = {
  id: string | null
  user_id: string
  date: string
  start: string
  end: string
  break_minutes: number
  class_id: string | null
  status: ShiftStatus
  notes: string
}

const STATUS_OPTIONS = SHIFT_STATUSES.map((s) => SHIFT_STATUS_LABELS[s])

export function ShiftModal({ draft, locationId, staff, classes, canDelete, onClose, onSaved }: {
  draft: ShiftDraft
  locationId: string
  staff: RosterStaff[]
  classes: { id: string; name: string }[]
  canDelete: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const [d, setD] = useState(draft)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const person = staff.find((s) => s.id === d.user_id)
  const set = <K extends keyof ShiftDraft>(k: K, v: ShiftDraft[K]) => setD((x) => ({ ...x, [k]: v }))

  async function send(method: "POST" | "PATCH" | "DELETE", body?: unknown) {
    setSaving(true); setError(null)
    const url = d.id ? `/api/roster/shifts/${d.id}` : "/api/roster/shifts"
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })
    const out = await res.json().catch(() => null)
    setSaving(false)
    if (!res.ok) { setError(out?.error ?? "Could not save the shift"); return }
    if (out?.warnings?.length && !warnings.length) {
      // Saved, but show the pending-leave warning once before closing.
      setWarnings(out.warnings)
      if (!d.id) setD((x) => ({ ...x, id: out.shift.id }))
      return
    }
    onSaved()
  }

  function save() {
    if (warnings.length) { onSaved(); return }
    void send(d.id ? "PATCH" : "POST", {
      user_id: d.user_id, location_id: locationId, class_id: d.class_id, date: d.date, start: d.start, end: d.end,
      break_minutes: d.break_minutes, status: d.status, notes: d.notes || null,
    })
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={d.id ? "Edit shift" : "Add shift"}
      sub="Times are local (Europe/Zurich). The break is taken around the middle of the shift."
      icon={<CalendarClock size={18} />}
      width={560}
      footerLeft={d.id && canDelete && !warnings.length ? (
        <MBtn variant="danger" disabled={saving} onClick={() => { if (confirm("Delete this shift? Cancelling keeps it on record.")) void send("DELETE") }}>Delete</MBtn>
      ) : undefined}
      footer={
        <>
          <MBtn variant="ghost" onClick={onClose}>{warnings.length ? "Close" : "Cancel"}</MBtn>
          <MBtn onClick={save} disabled={saving || !d.user_id}>{warnings.length ? "OK" : saving ? "Saving…" : "Save shift"}</MBtn>
        </>
      }
    >
      {error && <div role="alert" style={{ background: "#FDEAEA", color: "#C0392B", borderRadius: 8, padding: "8px 12px", fontSize: 12.5, marginBottom: 12 }}>{error}</div>}
      {warnings.length > 0 && (
        <div role="status" style={{ background: "#FEF3E2", color: "#B07A1A", borderRadius: 8, padding: "8px 12px", fontSize: 12.5, marginBottom: 12 }}>
          Shift saved. {warnings.join(" ")}
        </div>
      )}
      <MGrid>
        <MField label="Staff member" required colSpan={2} hint={person && !person.qualification_level ? "Qualification not set in work history — counted as one non-qualified staff member." : undefined}>
          <MSelect value={d.user_id} onChange={(e) => set("user_id", e.target.value)}>
            <option value="">Select…</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}{s.qualification_level ? ` — ${QUALIFICATION_LABELS[s.qualification_level]}` : ""}{!s.counts_toward_ratio ? " (not in ratio)" : ""}
              </option>
            ))}
          </MSelect>
        </MField>
        <MField label="Date" required>
          <MDateInput value={d.date} onChange={(v) => set("date", v)} />
        </MField>
        <MField label="Class" hint="Floaters count for the whole location only.">
          <MSelect value={d.class_id ?? ""} onChange={(e) => set("class_id", e.target.value || null)}>
            <option value="">Floater (no class)</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </MSelect>
        </MField>
        <MField label="Start" required>
          <MInput type="time" step={900} value={d.start} onChange={(e) => set("start", e.target.value)} />
        </MField>
        <MField label="End" required>
          <MInput type="time" step={900} value={d.end} onChange={(e) => set("end", e.target.value)} />
        </MField>
        <MField label="Break" hint="Unpaid break, not counted on the floor.">
          <MInput type="number" min={0} max={240} step={15} suf="min" value={d.break_minutes} onChange={(e) => set("break_minutes", Number(e.target.value) || 0)} />
        </MField>
        <MField label="Status">
          <MSegmented options={STATUS_OPTIONS} value={SHIFT_STATUS_LABELS[d.status]} onChange={(v) => set("status", SHIFT_STATUSES.find((s) => SHIFT_STATUS_LABELS[s] === v) ?? "planned")} />
        </MField>
        <MField label="Notes" optional colSpan={2}>
          <MInput value={d.notes} maxLength={500} onChange={(e) => set("notes", e.target.value)} placeholder="e.g. covers the outing" />
        </MField>
      </MGrid>
    </Modal>
  )
}
