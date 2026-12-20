"use client"

import { useState } from "react"
import { ClipboardList, Trash2 } from "lucide-react"
import { MBtn, MDateInput, MField, MGrid, MInput, MSection, MSelect, MToggle, Modal } from "@/components/ui/Modal"
import { DaysEditor } from "@/app/components/dashboard/enrollment/DaysEditor"
import { StagePill } from "@/app/components/dashboard/enrollment/badges"
import {
  ENQUIRY_SOURCES, SOURCE_LABELS, STAGE_LABELS, WAITLIST_STAGES,
  type PipelineEntry, type WaitlistStage,
} from "@/app/api/modules/waitlist/waitlist.types"
import { carePercentage, type BookingDays } from "@/lib/bookings"
import { formatAge, formatDate } from "@/components/ui/helper"
import { ContractsPanel } from "./ContractsPanel"
import { errorOf, type EnrollmentContext } from "./types"

export function EnquiryModal({ entry, ctx, onClose, onSaved, onDeleted }: {
  entry: PipelineEntry
  ctx: EnrollmentContext
  onClose: () => void
  onSaved: (e: PipelineEntry) => void
  onDeleted: (id: string) => void
}) {
  const [form, setForm] = useState({
    stage: entry.stage,
    class_id: entry.class_id ?? "",
    location_id: entry.location_id ?? "",
    desired_start_date: entry.desired_start_date ?? "",
    desired_days: (entry.desired_days ?? {}) as BookingDays,
    source: entry.source ?? "",
    sibling_enrolled: entry.sibling_enrolled,
    employer_partner: entry.employer_partner,
    notes: entry.notes ?? "",
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }))
  const cls = ctx.classes.find((c) => c.id === form.class_id)
  const name = `${entry.firstname ?? ""} ${entry.lastname ?? ""}`.trim()

  async function save() {
    setSaving(true)
    setError(null)
    const res = await fetch(`/api/enrollment/${entry.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        stage: form.stage,
        class_id: form.class_id || null,
        location_id: form.location_id || null,
        desired_start_date: form.desired_start_date || null,
        desired_days: Object.values(form.desired_days).some((v) => v && v !== "none") ? form.desired_days : null,
        source: form.source || null,
        sibling_enrolled: form.sibling_enrolled,
        employer_partner: form.employer_partner,
        notes: form.notes || null,
      }),
    })
    setSaving(false)
    if (!res.ok) { setError(await errorOf(res, "Could not save")); return }
    onSaved(await res.json())
  }

  async function remove() {
    if (!window.confirm(`Delete the enquiry for ${name}? The child and family stay in Kinderhub.`)) return
    const res = await fetch(`/api/enrollment/${entry.id}`, { method: "DELETE" })
    if (!res.ok) { setError(await errorOf(res, "Could not delete")); return }
    onDeleted(entry.id)
  }

  // Refresh the card after a contract action moved the stage.
  async function reload() {
    const res = await fetch(`/api/enrollment/${entry.id}`)
    if (res.ok) {
      const fresh: PipelineEntry = await res.json()
      onSaved(fresh)
      set("stage", fresh.stage)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={name || "Enquiry"}
      sub={[entry.family_name, entry.date_of_birth ? `born ${formatDate(entry.date_of_birth)} (${formatAge(entry.date_of_birth)})` : null].filter(Boolean).join(" · ")}
      icon={<ClipboardList size={16} />}
      width={760}
      footerLeft={ctx.canDelete ? <MBtn variant="danger" onClick={remove}><Trash2 size={13} /> Delete</MBtn> : undefined}
      footer={
        <>
          <MBtn variant="ghost" onClick={onClose}>Close</MBtn>
          {ctx.canEdit && <MBtn onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</MBtn>}
        </>
      }
    >
      <div style={{ padding: "18px 22px", display: "flex", flexDirection: "column", gap: 4 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
          <StagePill stage={entry.stage} />
          {entry.kid_status === "prospect" && <span style={{ fontSize: 11.5, color: "var(--kh-ink-500)" }}>Prospect (not enrolled yet)</span>}
          <span style={{ fontSize: 11.5, color: "var(--kh-ink-400)" }}>On the list since {formatDate(entry.created_at)}</span>
        </div>

        <MSection title="Priority score" desc={`${entry.priority.total} points`}>
          <table className="kh-table" style={{ fontSize: 12.5 }}>
            <tbody>
              {entry.priority.parts.map((p) => (
                <tr key={p.factor}>
                  <td>{p.label}</td>
                  <td style={{ color: "var(--kh-ink-500)" }}>{p.detail}</td>
                  <td style={{ textAlign: "right", fontFamily: "var(--kh-font-mono)", fontWeight: 600 }}>+{p.points}</td>
                </tr>
              ))}
              <tr>
                <td colSpan={2} style={{ fontWeight: 600 }}>Total</td>
                <td style={{ textAlign: "right", fontFamily: "var(--kh-font-mono)", fontWeight: 700 }}>{entry.priority.total}</td>
              </tr>
            </tbody>
          </table>
          <p style={{ fontSize: 11, color: "var(--kh-ink-400)", marginTop: 6 }}>
            Weights are set under Priority on the enrollment page. The score is recalculated every time the list loads.
          </p>
        </MSection>

        <MSection title="Enquiry">
          <MGrid>
            <MField label="Stage">
              <MSelect value={form.stage} disabled={!ctx.canEdit} onChange={(e) => set("stage", e.target.value as WaitlistStage)}>
                {WAITLIST_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
              </MSelect>
            </MField>
            <MField label="Source" optional>
              <MSelect value={form.source} disabled={!ctx.canEdit} onChange={(e) => set("source", e.target.value)}>
                <option value="">—</option>
                {ENQUIRY_SOURCES.map((s) => <option key={s} value={s}>{SOURCE_LABELS[s]}</option>)}
              </MSelect>
            </MField>
            <MField label="Class" optional hint="Leave empty if any class will do">
              <MSelect value={form.class_id} disabled={!ctx.canEdit} onChange={(e) => set("class_id", e.target.value)}>
                <option value="">Any class</option>
                {ctx.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </MSelect>
            </MField>
            <MField label="Location" optional>
              <MSelect value={form.location_id} disabled={!ctx.canEdit} onChange={(e) => set("location_id", e.target.value)}>
                <option value="">Any location</option>
                {ctx.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </MSelect>
            </MField>
            <MField label="Desired start" optional>
              <MDateInput value={form.desired_start_date} disabled={!ctx.canEdit} onChange={(v) => set("desired_start_date", v)} />
            </MField>
            <MField label="Care" hint="From the desired days">
              <MInput value={`${carePercentage(form.desired_days, ctx.units)}%`} readOnly />
            </MField>
            <MField label="Desired days" colSpan={2}>
              <DaysEditor value={form.desired_days} weekdays={cls?.weekdays} disabled={!ctx.canEdit} onChange={(d) => set("desired_days", d)} />
            </MField>
          </MGrid>
          <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
            <MToggle on={form.sibling_enrolled} title="Sibling enrolled" desc="A brother or sister already attends" onChange={ctx.canEdit ? (v) => set("sibling_enrolled", v) : undefined} />
            <MToggle on={form.employer_partner} title="Partner employer" desc="A parent works for a partner employer" onChange={ctx.canEdit ? (v) => set("employer_partner", v) : undefined} />
          </div>
          <div style={{ marginTop: 12 }}>
            <MField label="Notes" optional>
              <textarea
                className="kh-input"
                rows={3}
                value={form.notes}
                disabled={!ctx.canEdit}
                onChange={(e) => set("notes", e.target.value)}
                placeholder="Tour date, questions, preferences… (no health details)"
              />
            </MField>
          </div>
          {error && <p role="alert" style={{ color: "#C0392B", fontSize: 12.5, marginTop: 8 }}>{error}</p>}
        </MSection>

        <ContractsPanel entry={entry} ctx={ctx} onChanged={reload} />
      </div>
    </Modal>
  )
}
