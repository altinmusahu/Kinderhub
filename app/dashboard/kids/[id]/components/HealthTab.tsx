"use client"

import { useCallback, useEffect, useState } from "react"
import { ChevronDown, History, Pill, Plus, ShieldCheck } from "lucide-react"
import { Spinner } from "@/components/ui/Spinner"
import { AllergenChip, EpiPenMark, SeverityBadge } from "@/components/ui/HealthBadges"
import { formatDate, formatDateTime } from "@/components/ui/helper"
import { ALLERGEN_CATEGORIES, ALLERGEN_LABELS, EDITABLE_NOTE_TYPES, NOTE_TYPE_LABELS, SEVERITIES, SEVERITY_LABELS, isLegacyNoteType } from "@/lib/kid-health"
import type { KidAllergy, KidHealthRecord, KidMedicalNote, KidMedicationPlan } from "@/app/api/modules/kid_health/kid_health.types"
import type { SensitiveAccessEntry } from "@/app/api/modules/sensitive_access/sensitive_access.types"
import type { HealthAccess } from "@/lib/permissions/kid-access"
import { RecordFormModal, toPayload, type FieldSpec, type FormValues } from "./RecordFormModal"
import { send } from "./api"

type Person = { id: string; name: string }
type Editing =
  | { kind: "allergies" | "notes" | "medications"; item: KidAllergy | KidMedicalNote | KidMedicationPlan | null }
  | { kind: "medication-logs"; plan: KidMedicationPlan }
  | { kind: "convert"; note: KidMedicalNote }

const ALLERGY_FIELDS: FieldSpec[] = [
  { name: "allergen", label: "Allergen", kind: "text", required: true, placeholder: "e.g. Peanuts, cashews", max: 120 },
  { name: "allergen_category", label: "Category", kind: "select", required: true, options: ALLERGEN_CATEGORIES.map((c) => [c, ALLERGEN_LABELS[c]] as const) },
  { name: "severity", label: "Severity", kind: "select", required: true, options: SEVERITIES.map((s) => [s, SEVERITY_LABELS[s]] as const) },
  { name: "reaction", label: "Reaction", kind: "textarea", placeholder: "What happens on exposure", max: 1000 },
  { name: "action_plan", label: "Action plan", kind: "textarea", placeholder: "What staff must do, step by step", max: 2000 },
  { name: "has_epipen", label: "Carries an EpiPen", kind: "toggle" },
  { name: "verified_by_doctor", label: "Verified by a doctor", kind: "toggle" },
]
const NOTE_FIELDS: FieldSpec[] = [
  { name: "type", label: "Type", kind: "select", required: true, options: EDITABLE_NOTE_TYPES.map((t) => [t, NOTE_TYPE_LABELS[t]] as const) },
  { name: "title", label: "Title", kind: "text", required: true, placeholder: "e.g. Asthma", max: 160 },
  { name: "notes", label: "Notes", kind: "textarea", max: 4000 },
]
const planFields = (guardians: Person[]): FieldSpec[] => [
  { name: "name", label: "Medication", kind: "text", required: true, max: 160 },
  { name: "dose", label: "Dose", kind: "text", required: true, placeholder: "e.g. 2 puffs, 5 ml", max: 120 },
  { name: "route", label: "Route", kind: "text", placeholder: "oral, inhaled…", max: 60 },
  { name: "schedule_text", label: "Schedule", kind: "text", placeholder: "e.g. 12:00 daily", max: 500 },
  { name: "as_needed", label: "As needed (PRN)", kind: "toggle" },
  { name: "reason", label: "Reason", kind: "text", max: 500, span: 2 },
  { name: "start_date", label: "Start date", kind: "date", required: true },
  { name: "end_date", label: "End date", kind: "date" },
  { name: "authorised_by_parent_id", label: "Authorised by", kind: "select", options: guardians.map((g) => [g.id, g.name] as const), span: 2 },
]
const logFields = (staff: Person[], me: string): FieldSpec[] => [
  { name: "dose_given", label: "Dose given", kind: "text", required: true, max: 120 },
  { name: "witnessed_by_user_id", label: "Witnessed by", kind: "select", options: staff.filter((s) => s.id !== me).map((s) => [s.id, s.name] as const) },
  { name: "notes", label: "Notes", kind: "textarea", max: 1000 },
]

/**
 * Pre-fill for "Convert to allergy": the imported text goes where it most likely belongs, but
 * category and severity stay empty — staff must pick them, nothing is guessed.
 */
function convertDefaults(note: KidMedicalNote): FormValues {
  const text = (note.notes ?? "").trim()
  return note.type === "legacy_allergy"
    ? { allergen: text.slice(0, 120), reaction: text.length > 120 ? text.slice(0, 1000) : "" }
    : { action_plan: text.slice(0, 2000) }
}

const today = () => new Date().toISOString().slice(0, 10)
const values = (fields: FieldSpec[], item?: Record<string, unknown> | null, defaults: FormValues = {}): FormValues =>
  Object.fromEntries(fields.map((f) => {
    const v = item?.[f.name] ?? defaults[f.name]
    return [f.name, f.kind === "toggle" ? !!v : v == null ? "" : String(v)]
  }))

const card = { padding: "16px 18px" } as const
const sectionHead = { display: "flex", alignItems: "center", gap: 8, marginBottom: 12, flexWrap: "wrap" } as const
const rowBox = { padding: "11px 13px", borderRadius: 11, border: "1px solid var(--kh-border)", background: "var(--kh-ink-50)" } as const

function AddButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" className="kh-btn" onClick={onClick} style={{ marginLeft: "auto", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 5 }}>
      <Plus size={12} /> {label}
    </button>
  )
}

function RowActions({ onEdit, onDelete, canDelete = true }: { onEdit: () => void; onDelete: () => void; canDelete?: boolean }) {
  const btn = { fontSize: 11.5, padding: "3px 9px", borderRadius: 7, border: "1px solid var(--kh-border)", background: "var(--kh-surface)", cursor: "pointer", color: "var(--kh-ink-600)" } as const
  return (
    <div style={{ display: "flex", gap: 6, marginLeft: "auto", flexShrink: 0 }}>
      <button type="button" style={btn} onClick={onEdit}>Edit</button>
      {canDelete && <button type="button" style={{ ...btn, color: "#B42318" }} onClick={onDelete}>Delete</button>}
    </div>
  )
}

function AccessLogPanel({ kidId }: { kidId: string }) {
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<SensitiveAccessEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function toggle() {
    const next = !open
    setOpen(next)
    if (next && rows === null) {
      const r = await send<SensitiveAccessEntry[]>(`/api/children/${kidId}/health/access-log`)
      if (r.ok) setRows(r.data ?? [])
      else setError(r.error)
    }
  }

  return (
    <div className="kh-card" style={card}>
      <button type="button" onClick={toggle} aria-expanded={open} style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left" }}>
        <History size={14} style={{ color: "var(--kh-ink-500)" }} />
        <span className="kh-card-title">Access log</span>
        <span style={{ fontSize: 11.5, color: "var(--kh-ink-400)" }}>Who viewed, edited or exported this child&apos;s health data</span>
        <ChevronDown size={14} style={{ marginLeft: "auto", transform: open ? "rotate(180deg)" : undefined, transition: "transform .15s" }} />
      </button>
      {open && (
        <div style={{ marginTop: 12 }}>
          {error ? <div style={{ fontSize: 12.5, color: "#B42318" }}>{error}</div>
            : rows === null ? <Spinner size="sm" />
            : rows.length === 0 ? <div style={{ fontSize: 12.5, color: "var(--kh-ink-400)" }}>No entries yet.</div>
            : (
              <div className="kh-table-scroll">
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                  <thead>
                    <tr>{["When", "Who", "Action", "Where"].map((h) => <th key={h} style={{ textAlign: "left", padding: "6px 8px", fontSize: 10.5, color: "var(--kh-ink-500)", textTransform: "uppercase", letterSpacing: ".05em", borderBottom: "1px solid var(--kh-ink-100)" }}>{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td style={{ padding: "6px 8px", fontFamily: "var(--kh-font-mono)", fontSize: 11.5, whiteSpace: "nowrap" }}>{formatDateTime(r.created_at)}</td>
                        <td style={{ padding: "6px 8px" }}>{r.user_name ?? "—"}</td>
                        <td style={{ padding: "6px 8px", textTransform: "capitalize" }}>{r.action}</td>
                        <td style={{ padding: "6px 8px", color: "var(--kh-ink-500)" }}>{r.context.replace(/_/g, " ")}{r.subject_type === "class" ? " (whole class)" : r.subject_type === "tenant" ? " (all children)" : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
        </div>
      )}
    </div>
  )
}

export function HealthTab({ kidId, kidName, guardians, staff, viewerId }: {
  kidId: string
  kidName: string
  guardians: Person[]
  staff: Person[]
  viewerId: string
}) {
  const [record, setRecord] = useState<(KidHealthRecord & { access: HealthAccess }) | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  // Each load is one logged view (sensitive_data_access_log), so reload only after a change.
  const load = useCallback(async () => {
    const r = await send<KidHealthRecord & { access: HealthAccess }>(`/api/children/${kidId}/health`)
    if (r.ok) { setRecord(r.data); setError(null) } else setError(r.error)
  }, [kidId])

  useEffect(() => {
    let cancelled = false
    send<KidHealthRecord & { access: HealthAccess }>(`/api/children/${kidId}/health`).then((r) => {
      if (cancelled) return
      if (r.ok) setRecord(r.data)
      else setError(r.error)
    })
    return () => { cancelled = true }
  }, [kidId])

  async function remove(entity: string, id: string, what: string) {
    if (!window.confirm(`Delete this ${what}?`)) return
    const r = await send(`/api/children/${kidId}/health/${entity}/${id}`, "DELETE")
    if (r.ok) { setActionError(null); load() } else setActionError(r.error)
  }

  async function endPlan(plan: KidMedicationPlan) {
    if (!window.confirm(`End ${plan.name} as of today?`)) return
    const r = await send(`/api/children/${kidId}/health/medications/${plan.id}`, "PATCH", { end_date: today() })
    if (r.ok) { setActionError(null); load() } else setActionError(r.error)
  }

  if (error) return <div className="kh-card" style={{ ...card, fontSize: 13, color: "var(--kh-ink-500)" }}>{error}</div>
  if (!record) return <div style={{ padding: 32, display: "flex", justifyContent: "center" }}><Spinner /></div>

  const { access } = record
  const todayIso = today()

  let modal: React.ReactNode = null
  if (editing) {
    const base = `/api/children/${kidId}/health`
    if (editing.kind === "convert") {
      const note = editing.note
      const initial = values(ALLERGY_FIELDS, null, convertDefaults(note))
      modal = (
        <RecordFormModal title="Convert to allergy" sub={`${kidName} · the imported note is removed when you save`} fields={ALLERGY_FIELDS}
          initial={initial} submitLabel="Save allergy"
          onClose={() => setEditing(null)}
          onSubmit={async (v) => {
            const r = await send(`${base}/notes/${note.id}/convert`, "POST", toPayload(ALLERGY_FIELDS, v))
            if (r.ok) load()
            return r.error
          }} />
      )
    } else if (editing.kind === "medication-logs") {
      const fields = logFields(staff, viewerId)
      modal = (
        <RecordFormModal title={`Record dose — ${editing.plan.name}`} sub={`${kidName} · given by you, now`} fields={fields}
          initial={values(fields, null, { dose_given: editing.plan.dose })} submitLabel="Record"
          onClose={() => setEditing(null)}
          onSubmit={async (v) => {
            const r = await send(`${base}/medication-logs`, "POST", { ...toPayload(fields, v), plan_id: editing.plan.id })
            if (r.ok) load()
            return r.error
          }} />
      )
    } else {
      const fields = editing.kind === "allergies" ? ALLERGY_FIELDS : editing.kind === "notes" ? NOTE_FIELDS : planFields(guardians)
      const label = editing.kind === "allergies" ? "allergy" : editing.kind === "notes" ? "medical note" : "medication plan"
      const item = editing.item as unknown as Record<string, unknown> | null
      const initial = values(fields, item, editing.kind === "medications" ? { start_date: todayIso } : {})
      modal = (
        <RecordFormModal title={`${item ? "Edit" : "Add"} ${label}`} sub={kidName} fields={fields} initial={initial}
          onClose={() => setEditing(null)}
          onSubmit={async (v) => {
            const r = item
              ? await send(`${base}/${editing.kind}/${item.id}`, "PATCH", toPayload(fields, v, initial))
              : await send(`${base}/${editing.kind}`, "POST", toPayload(fields, v))
            if (r.ok) load()
            return r.error
          }} />
      )
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, color: "var(--kh-ink-400)" }}>
        <ShieldCheck size={13} /> Confidential health information. Each time you open this tab it&apos;s recorded in the access log.
      </div>
      {actionError && <div role="alert" style={{ padding: "8px 12px", background: "var(--kh-pink-bg)", borderRadius: 8, fontSize: 12.5, color: "var(--kh-pink-d)" }}>{actionError}</div>}

      {/* Allergies */}
      <div className="kh-card" style={card}>
        <div style={sectionHead}>
          <span className="kh-card-title">Allergies</span>
          {access.edit && <AddButton label="Add allergy" onClick={() => setEditing({ kind: "allergies", item: null })} />}
        </div>
        {record.allergies.length === 0 ? <p style={{ margin: 0, fontSize: 13, color: "var(--kh-ink-400)" }}>No allergies recorded.</p> : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {record.allergies.map((a) => (
              <div key={a.id} style={{ ...rowBox, borderColor: a.severity === "anaphylaxis" ? "#F5A3A3" : "var(--kh-border)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <SeverityBadge severity={a.severity} />
                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>{a.allergen}</span>
                  <AllergenChip category={a.allergen_category} active={false} />
                  {a.has_epipen && <EpiPenMark />}
                  {a.verified_by_doctor && <span style={{ fontSize: 11, color: "var(--kh-sage-d)" }}>✓ Doctor verified</span>}
                  {access.edit && <RowActions onEdit={() => setEditing({ kind: "allergies", item: a })} onDelete={() => remove("allergies", a.id, "allergy")} />}
                </div>
                {a.reaction && <div style={{ marginTop: 6, fontSize: 12.5 }}><strong>Reaction:</strong> {a.reaction}</div>}
                {a.action_plan && <div style={{ marginTop: 4, fontSize: 12.5 }}><strong>Action plan:</strong> {a.action_plan}</div>}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Medical notes */}
      <div className="kh-card" style={card}>
        <div style={sectionHead}>
          <span className="kh-card-title">Medical notes</span>
          {access.edit && <AddButton label="Add note" onClick={() => setEditing({ kind: "notes", item: null })} />}
        </div>
        {record.medical_notes.length === 0 ? <p style={{ margin: 0, fontSize: 13, color: "var(--kh-ink-400)" }}>No medical notes.</p> : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {record.medical_notes.map((n) => {
              const legacy = isLegacyNoteType(n.type)
              return (
              <div key={n.id} style={{ ...rowBox, borderColor: legacy ? "#E8C27A" : "var(--kh-border)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  {legacy && <span style={{ fontSize: 11, fontWeight: 600, padding: "2px 8px", borderRadius: 999, background: "#FDF3E1", color: "#8A5A12" }}>Needs review</span>}
                  <span style={{ fontSize: 10.5, fontFamily: "var(--kh-font-mono)", textTransform: "uppercase", letterSpacing: ".06em", color: "var(--kh-ink-400)" }}>{NOTE_TYPE_LABELS[n.type] ?? n.type}</span>
                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>{n.title}</span>
                  {access.edit && (
                    <div style={{ display: "flex", gap: 6, marginLeft: "auto", flexWrap: "wrap" }}>
                      {legacy && <button type="button" className="kh-btn" style={{ fontSize: 11.5, padding: "3px 9px" }} onClick={() => setEditing({ kind: "convert", note: n })}>Convert to allergy</button>}
                      <RowActions onEdit={() => setEditing({ kind: "notes", item: n })} onDelete={() => remove("notes", n.id, "note")} />
                    </div>
                  )}
                </div>
                {legacy && <div style={{ marginTop: 4, fontSize: 11.5, color: "var(--kh-ink-500)" }}>Copied from the old free-text field. Convert it to an allergy, or edit it and pick a type.</div>}
                {n.notes && <div style={{ marginTop: 6, fontSize: 12.5, whiteSpace: "pre-wrap" }}>{n.notes}</div>}
              </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Medication */}
      <div className="kh-card" style={card}>
        <div style={sectionHead}>
          <span className="kh-card-title">Medication</span>
          {access.edit && <AddButton label="Add medication plan" onClick={() => setEditing({ kind: "medications", item: null })} />}
        </div>
        {record.medication_plans.length === 0 ? <p style={{ margin: 0, fontSize: 13, color: "var(--kh-ink-400)" }}>No medication plans.</p> : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {record.medication_plans.map((p) => {
              const ended = !!p.end_date && p.end_date < todayIso
              const authorisedBy = guardians.find((g) => g.id === p.authorised_by_parent_id)?.name
              return (
                <div key={p.id} style={{ ...rowBox, opacity: ended ? 0.7 : 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <Pill size={14} style={{ color: "var(--kh-peach-d)" }} />
                    <span style={{ fontWeight: 600, fontSize: 13.5 }}>{p.name}</span>
                    <span style={{ fontSize: 12.5 }}>{p.dose}{p.route ? ` · ${p.route}` : ""}</span>
                    {ended && <span style={{ fontSize: 11, color: "var(--kh-ink-500)" }}>Ended</span>}
                    {access.edit && (
                      <div style={{ display: "flex", gap: 6, marginLeft: "auto", flexWrap: "wrap" }}>
                        {!ended && <button type="button" className="kh-btn" style={{ fontSize: 11.5, padding: "3px 9px" }} onClick={() => setEditing({ kind: "medication-logs", plan: p })}>Record dose</button>}
                        {/* A plan with administration records is ended, never deleted. */}
                        {!ended && p.logs.length > 0 && <button type="button" className="kh-btn" style={{ fontSize: 11.5, padding: "3px 9px" }} onClick={() => endPlan(p)}>End plan</button>}
                        <RowActions onEdit={() => setEditing({ kind: "medications", item: p })} canDelete={p.logs.length === 0}
                          onDelete={() => remove("medications", p.id, "medication plan")} />
                      </div>
                    )}
                  </div>
                  <div style={{ marginTop: 6, fontSize: 12, color: "var(--kh-ink-600)", display: "flex", gap: 12, flexWrap: "wrap" }}>
                    <span>{p.as_needed ? "As needed" : p.schedule_text ?? "No schedule"}</span>
                    <span>{formatDate(p.start_date)} – {p.end_date ? formatDate(p.end_date) : "ongoing"}</span>
                    {p.reason && <span>Reason: {p.reason}</span>}
                    <span>{authorisedBy ? `Authorised by ${authorisedBy}` : "No parent authorisation recorded"}</span>
                  </div>
                  {p.logs.length > 0 && (
                    <div style={{ marginTop: 8, borderTop: "1px solid var(--kh-ink-100)", paddingTop: 6 }}>
                      {p.logs.slice(0, 5).map((l) => (
                        <div key={l.id} style={{ display: "flex", gap: 8, fontSize: 12, padding: "3px 0", flexWrap: "wrap", alignItems: "center" }}>
                          <span style={{ fontFamily: "var(--kh-font-mono)", fontSize: 11.5 }}>{formatDateTime(l.given_at)}</span>
                          <span>{l.dose_given}</span>
                          <span style={{ color: "var(--kh-ink-500)" }}>by {l.given_by_name ?? "—"}{l.witnessed_by_name ? `, witnessed by ${l.witnessed_by_name}` : ""}</span>
                          {access.full && <button type="button" onClick={() => remove("medication-logs", l.id, "administration record")} style={{ marginLeft: "auto", fontSize: 11, border: "none", background: "none", color: "#B42318", cursor: "pointer" }}>Delete</button>}
                        </div>
                      ))}
                      {p.logs.length > 5 && <div style={{ fontSize: 11.5, color: "var(--kh-ink-400)" }}>+ {p.logs.length - 5} earlier</div>}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {access.full && <AccessLogPanel kidId={kidId} />}
      {modal}
    </div>
  )
}
