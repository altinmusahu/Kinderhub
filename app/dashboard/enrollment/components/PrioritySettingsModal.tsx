"use client"

import { useState } from "react"
import { Settings2 } from "lucide-react"
import { MBtn, MField, MGrid, MInput, MSection, Modal } from "@/components/ui/Modal"
import type { DayUnits } from "@/lib/bookings"
import type { PriorityWeights } from "@/lib/enrollment-priority"
import { errorOf } from "./types"

const WEIGHT_FIELDS: { key: keyof PriorityWeights; label: string; hint: string }[] = [
  { key: "sibling_enrolled", label: "Sibling enrolled", hint: "Points when a brother or sister attends" },
  { key: "employer_partner", label: "Partner employer", hint: "Points for partner-employer families" },
  { key: "per_month_waiting", label: "Per month waiting", hint: "Points per full month on the list" },
  { key: "max_waiting_months", label: "Max. months counted", hint: "Waiting time stops counting after this" },
  { key: "per_10_percent_care", label: "Per 10% care", hint: "Points per 10% of a full week wanted" },
]
const UNIT_FIELDS: { key: keyof DayUnits; label: string; hint: string }[] = [
  { key: "full", label: "Full day", hint: "Units for a full day" },
  { key: "half_am", label: "Morning", hint: "Units for a half day (am)" },
  { key: "half_pm", label: "Afternoon", hint: "Units for a half day (pm)" },
  { key: "full_week_units", label: "Full week (100%)", hint: "Units that make 100% care" },
]

export function PrioritySettingsModal({ weights, units, canEdit, onClose, onSaved }: {
  weights: PriorityWeights
  units: DayUnits
  canEdit: boolean
  onClose: () => void
  onSaved: (w: PriorityWeights, u: DayUnits) => void
}) {
  const [w, setW] = useState<Record<string, string>>(Object.fromEntries(Object.entries(weights).map(([k, v]) => [k, String(v)])))
  const [u, setU] = useState<Record<string, string>>(Object.fromEntries(Object.entries(units).map(([k, v]) => [k, String(v)])))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setSaving(true); setError(null)
    const priority_weights = Object.fromEntries(Object.entries(w).map(([k, v]) => [k, Number(v)]))
    const day_units = Object.fromEntries(Object.entries(u).map(([k, v]) => [k, Number(v)]))
    const res = await fetch("/api/enrollment/settings", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ priority_weights, day_units }),
    })
    setSaving(false)
    if (!res.ok) { setError(await errorOf(res, "Could not save")); return }
    const body = await res.json()
    onSaved(body.priority_weights, body.day_units)
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Priority & care units"
      sub={canEdit ? "How the enrollment score and care percentage are calculated" : "Read only: changing these needs Settings edit access"}
      icon={<Settings2 size={16} />}
      width={620}
      footer={
        <>
          <MBtn variant="ghost" onClick={onClose}>Close</MBtn>
          {canEdit && <MBtn onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</MBtn>}
        </>
      }
    >
      <div style={{ padding: "18px 22px" }}>
        <MSection idx="01" title="Priority weights">
          <MGrid>
            {WEIGHT_FIELDS.map((f) => (
              <MField key={f.key} label={f.label} hint={f.hint}>
                <MInput type="number" min={0} step={1} disabled={!canEdit} value={w[f.key]} onChange={(e) => setW((x) => ({ ...x, [f.key]: e.target.value }))} />
              </MField>
            ))}
          </MGrid>
        </MSection>
        <MSection idx="02" title="Day units" desc="Care % = booked units ÷ full week">
          <MGrid>
            {UNIT_FIELDS.map((f) => (
              <MField key={f.key} label={f.label} hint={f.hint}>
                <MInput type="number" min={0} step={0.1} disabled={!canEdit} value={u[f.key]} onChange={(e) => setU((x) => ({ ...x, [f.key]: e.target.value }))} />
              </MField>
            ))}
          </MGrid>
          <p style={{ fontSize: 11, color: "var(--kh-ink-400)", marginTop: 8 }}>
            Existing bookings keep their stored care % until they are next saved.
          </p>
        </MSection>
        {error && <p role="alert" style={{ color: "#C0392B", fontSize: 12.5 }}>{error}</p>}
      </div>
    </Modal>
  )
}
