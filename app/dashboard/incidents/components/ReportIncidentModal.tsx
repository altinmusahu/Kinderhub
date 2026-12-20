"use client"

import { useState } from "react"
import { AlertTriangle } from "lucide-react"
import { MBtn, MDateInput, MField, MInput, MSelect, Modal } from "@/components/ui/Modal"
import {
  INCIDENT_SEVERITIES, INCIDENT_TYPES, INCIDENT_TYPE_LABELS, SEVERITY_LABELS, isHealthIncidentType,
  type IncidentSeverity, type IncidentType, type IncidentView,
} from "@/app/api/modules/incidents/incidents.types"
import { joinLocal, splitLocal } from "./format"

const area = { padding: "9px 11px", border: "1px solid var(--kh-border)", borderRadius: 9, background: "var(--kh-bg)", fontSize: 13, fontFamily: "inherit", resize: "vertical", width: "100%", boxSizing: "border-box" } as const

type Kid = { id: string; firstname: string; lastname: string }

/** Report a new incident (with roster) or edit an open one (incident given). */
export function ReportIncidentModal({ classId, roster, incident, canEditHealth, onClose, onSaved }: {
  classId: string
  roster: Kid[]
  incident?: IncidentView
  canEditHealth: boolean
  onClose: () => void
  onSaved: (i: IncidentView) => void
}) {
  const start = splitLocal(incident?.occurred_at ?? new Date().toISOString())
  const [kidId, setKidId] = useState(incident?.kid_id ?? roster[0]?.id ?? "")
  const [type, setType] = useState<IncidentType>(incident?.incident_type ?? (canEditHealth ? "injury" : "behaviour"))
  const [severity, setSeverity] = useState<IncidentSeverity>(incident?.severity ?? "minor")
  const [date, setDate] = useState(start.date)
  const [time, setTime] = useState(start.time)
  const [location, setLocation] = useState(incident?.location_text ?? "")
  const [description, setDescription] = useState(incident?.description ?? "")
  const [firstAid, setFirstAid] = useState(incident?.first_aid_given ?? "")
  const [actionTaken, setActionTaken] = useState(incident?.action_taken ?? "")
  const [witnesses, setWitnesses] = useState(incident?.witnesses_text ?? "")
  const [followUp, setFollowUp] = useState(incident?.follow_up_needed ?? false)
  const [followUpNotes, setFollowUpNotes] = useState(incident?.follow_up_notes ?? "")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const types = INCIDENT_TYPES.filter((t) => canEditHealth || !isHealthIncidentType(t))

  async function save(submit: boolean) {
    const occurred_at = joinLocal(date, time)
    if (!kidId) return setError("Select a child.")
    if (!occurred_at) return setError("Enter the date and time it happened.")
    if (!description.trim()) return setError("Describe what happened.")
    setSaving(true); setError(null)
    const fields = {
      incident_type: type, severity, occurred_at, location_text: location, description,
      first_aid_given: firstAid, action_taken: actionTaken, witnesses_text: witnesses,
      follow_up_needed: followUp, follow_up_notes: followUpNotes,
    }
    const res = incident
      ? await fetch(`/api/classes/${classId}/incidents/${incident.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(fields) })
      : await fetch(`/api/classes/${classId}/incidents`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kid_id: kidId, ...fields, submit }) })
    const body = await res.json().catch(() => ({}))
    setSaving(false)
    if (!res.ok) return setError(body.error ?? "Could not save the incident.")
    onSaved(body as IncidentView)
    onClose()
  }

  const footer = (
    <>
      <MBtn variant="secondary" onClick={onClose}>Cancel</MBtn>
      {!incident && <MBtn variant="secondary" onClick={() => save(false)} disabled={saving}>Save draft</MBtn>}
      <MBtn onClick={() => save(true)} disabled={saving || (!incident && roster.length === 0)}>
        {saving ? "Saving…" : incident ? "Save changes" : "Submit report"}
      </MBtn>
    </>
  )

  return (
    <Modal open onClose={onClose} title={incident ? "Edit incident" : "Report incident"} sub={incident ? incident.kid_name ?? undefined : "Submitted reports go to the lead teacher for review"}
      icon={<AlertTriangle size={16} />} width={640} footer={footer}>
      <div className="kh-field-grid">
        {!incident && (
          <MField label="Child" required colSpan={2}>
            <MSelect value={kidId} onChange={(e) => setKidId(e.target.value)}>
              {roster.length === 0 && <option value="">No children in this class</option>}
              {roster.map((k) => <option key={k.id} value={k.id}>{k.firstname} {k.lastname}</option>)}
            </MSelect>
          </MField>
        )}
        <MField label="Type" required hint={!canEditHealth ? "Health-related types need the Incident health details permission." : undefined}>
          <MSelect value={type} onChange={(e) => setType(e.target.value as IncidentType)}>
            {types.map((t) => <option key={t} value={t}>{INCIDENT_TYPE_LABELS[t]}</option>)}
          </MSelect>
        </MField>
        <MField label="Severity" required>
          <MSelect value={severity} onChange={(e) => setSeverity(e.target.value as IncidentSeverity)}>
            {INCIDENT_SEVERITIES.map((s) => <option key={s} value={s}>{SEVERITY_LABELS[s]}</option>)}
          </MSelect>
        </MField>
        <MField label="Date" required><MDateInput value={date} onChange={setDate} required /></MField>
        <MField label="Time" required><MInput type="time" value={time} onChange={(e) => setTime(e.target.value)} required /></MField>
        <MField label="Where" optional colSpan={2}><MInput value={location} onChange={(e) => setLocation(e.target.value)} maxLength={200} placeholder="e.g. Garden, climbing frame" /></MField>
        <MField label="What happened" required colSpan={2}>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} maxLength={4000} style={area} />
        </MField>
        <MField label="First aid given" optional colSpan={2}>
          <textarea value={firstAid} onChange={(e) => setFirstAid(e.target.value)} rows={2} maxLength={2000} style={area} />
        </MField>
        <MField label="Other action taken" optional colSpan={2}>
          <textarea value={actionTaken} onChange={(e) => setActionTaken(e.target.value)} rows={2} maxLength={2000} style={area} />
        </MField>
        <MField label="Witnesses" optional colSpan={2} hint="Staff present. Don't name other children.">
          <MInput value={witnesses} onChange={(e) => setWitnesses(e.target.value)} maxLength={500} />
        </MField>
        <MField colSpan={2}>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "var(--kh-ink-700)" }}>
            <input type="checkbox" checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} /> Follow-up needed
          </label>
        </MField>
        {followUp && (
          <MField label="Follow-up notes" optional colSpan={2}>
            <textarea value={followUpNotes} onChange={(e) => setFollowUpNotes(e.target.value)} rows={2} maxLength={2000} style={area} />
          </MField>
        )}
      </div>
      {error && <div role="alert" style={{ marginTop: 12, padding: "8px 12px", background: "var(--kh-pink-bg)", borderRadius: 8, fontSize: 12, color: "var(--kh-pink-d)" }}>{error}</div>}
    </Modal>
  )
}
