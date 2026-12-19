"use client"

import Link from "next/link"
import { useState } from "react"
import { Utensils } from "lucide-react"
import { formatAge, formatDate } from "@/components/ui/helper"
import { DIET_LABELS, DIET_PREFERENCES, type DietPreference } from "@/lib/diet"
import type { KidDiet } from "@/app/api/modules/kids/kids.types"
import { send } from "./api"

export type OverviewKid = {
  id: string
  date_of_birth: string | null
  gender: string | null
  personal_number: string | null
  class_id: string | null
  class_name: string | null
  family_id: string | null
  family_name: string | null
  waitlisted_class_names: string[]
}

/** A 'dietary' medical note (from the Health tab), shown here to everyone who can see the child. */
export type DietaryNote = { id: string; title: string; notes: string | null }

const card = { padding: "16px 18px" } as const
const label = { fontSize: 10.5, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)", textTransform: "uppercase", letterSpacing: ".06em" } as const

function Field({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <span style={label}>{name}</span>
      <span style={{ fontSize: 13, color: "var(--kh-ink-900)" }}>{children}</span>
    </div>
  )
}

function DietCard({ kidId, initial, canEdit, notes }: { kidId: string; initial: KidDiet; canEdit: boolean; notes: DietaryNote[] }) {
  const [diet, setDiet] = useState(initial)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<KidDiet>(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setSaving(true)
    const r = await send<KidDiet>(`/api/children/${kidId}/diet`, "PUT", { preferences: draft.preferences, notes: draft.notes })
    setSaving(false)
    if (r.ok && r.data) { setDiet(r.data); setEditing(false); setError(null) } else setError(r.error)
  }

  return (
    <div className="kh-card" style={card}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
        <Utensils size={14} style={{ color: "var(--kh-ink-500)" }} />
        <span className="kh-card-title">Diet</span>
        {canEdit && !editing && <button type="button" className="kh-btn" style={{ marginLeft: "auto", fontSize: 12 }} onClick={() => { setDraft(diet); setEditing(true) }}>Edit</button>}
      </div>
      <p style={{ margin: "0 0 10px", fontSize: 11.5, color: "var(--kh-ink-400)" }}>
        Preferences only (vegetarian, no pork…). Allergies and medical diets are recorded on the Health tab.
      </p>
      {editing ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {DIET_PREFERENCES.map((p) => {
              const on = draft.preferences.includes(p)
              return (
                <button key={p} type="button" aria-pressed={on} onClick={() => setDraft((d) => ({ ...d, preferences: on ? d.preferences.filter((x) => x !== p) : [...d.preferences, p] }))}
                  style={{ fontSize: 12, padding: "4px 10px", borderRadius: 999, cursor: "pointer", border: `1px solid ${on ? "var(--kh-sage-d)" : "var(--kh-border)"}`, background: on ? "var(--kh-sage-bg)" : "var(--kh-surface)", color: on ? "var(--kh-sage-d)" : "var(--kh-ink-600)" }}>
                  {DIET_LABELS[p]}
                </button>
              )
            })}
          </div>
          <textarea value={draft.notes ?? ""} onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))} maxLength={500} rows={2} placeholder="Other notes for the kitchen"
            style={{ padding: "8px 10px", border: "1px solid var(--kh-border)", borderRadius: 9, background: "var(--kh-bg)", fontSize: 12.5, fontFamily: "inherit", resize: "vertical" }} />
          {error && <div style={{ fontSize: 12, color: "#B42318" }}>{error}</div>}
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="kh-btn kh-btn--primary" onClick={save} disabled={saving} style={{ fontSize: 12 }}>{saving ? "Saving…" : "Save"}</button>
            <button type="button" className="kh-btn" onClick={() => setEditing(false)} style={{ fontSize: 12 }}>Cancel</button>
          </div>
        </div>
      ) : diet.preferences.length === 0 && !diet.notes ? (
        <p style={{ margin: 0, fontSize: 13, color: "var(--kh-ink-400)" }}>No dietary preferences.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {diet.preferences.map((p) => (
              <span key={p} style={{ fontSize: 12, padding: "3px 10px", borderRadius: 999, background: "var(--kh-sage-bg)", color: "var(--kh-sage-d)" }}>{DIET_LABELS[p as DietPreference] ?? p}</span>
            ))}
          </div>
          {diet.notes && <div style={{ fontSize: 12.5, color: "var(--kh-ink-700)" }}>{diet.notes}</div>}
        </div>
      )}
      {notes.length > 0 && (
        <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid var(--kh-ink-100)", display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: 10.5, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)", textTransform: "uppercase", letterSpacing: ".06em" }}>Dietary notes</span>
          {notes.map((n) => (
            <div key={n.id} style={{ fontSize: 12.5 }}>
              <div style={{ fontWeight: 600 }}>{n.title}</div>
              {n.notes && <div style={{ color: "var(--kh-ink-700)", whiteSpace: "pre-wrap" }}>{n.notes}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function OverviewTab({ kid, diet, dietaryNotes, canEditCare, guardians }: {
  kid: OverviewKid
  diet: KidDiet
  dietaryNotes: DietaryNote[]
  canEditCare: boolean
  guardians: { id: string; name: string; phone_number: string | null }[]
}) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>
      <div className="kh-card" style={card}>
        <div style={{ marginBottom: 12 }}><span className="kh-card-title">Details</span></div>
        <div className="kh-field-grid">
          <Field name="Date of birth">{formatDate(kid.date_of_birth)}</Field>
          <Field name="Age">{formatAge(kid.date_of_birth)}</Field>
          <Field name="Gender">{kid.gender || "—"}</Field>
          <Field name="External reference">{kid.personal_number || "—"}</Field>
          <Field name="Class">{kid.class_id ? <Link href={`/dashboard/classes/${kid.class_id}`} style={{ color: "var(--kh-peach-d)" }}>{kid.class_name}</Link> : "Not enrolled"}</Field>
          <Field name="Family">{kid.family_id ? <Link href={`/dashboard/families/${kid.family_id}`} style={{ color: "var(--kh-peach-d)" }}>{kid.family_name ?? "Family"}</Link> : "—"}</Field>
          {kid.waitlisted_class_names.length > 0 && <Field name="Waitlisted for">{kid.waitlisted_class_names.join(", ")}</Field>}
        </div>
      </div>
      <div className="kh-card" style={card}>
        <div style={{ marginBottom: 12 }}><span className="kh-card-title">Guardians</span></div>
        {guardians.length === 0 ? <p style={{ margin: 0, fontSize: 13, color: "var(--kh-ink-400)" }}>No guardians recorded.</p> : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {guardians.map((g) => (
              <div key={g.id} style={{ fontSize: 13 }}>
                <div style={{ fontWeight: 600 }}>{g.name}</div>
                {g.phone_number && <a href={`tel:${g.phone_number.replace(/[^+0-9]/g, "")}`} style={{ fontSize: 12, color: "var(--kh-peach-d)" }}>{g.phone_number}</a>}
              </div>
            ))}
          </div>
        )}
      </div>
      <DietCard kidId={kid.id} initial={diet} canEdit={canEditCare} notes={dietaryNotes} />
    </div>
  )
}
