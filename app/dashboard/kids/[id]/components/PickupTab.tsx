"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Ban, Camera, Phone, Plus } from "lucide-react"
import { Spinner } from "@/components/ui/Spinner"
import { formatDate, initialsFromName } from "@/components/ui/helper"
import type { AuthorisedPickupView, KidCareRecord, KidEmergencyContact, KidPickupRestriction } from "@/app/api/modules/kid_care/kid_care.types"
import { RecordFormModal, toPayload, type FieldSpec, type FormValues } from "./RecordFormModal"
import { send } from "./api"

type CareData = KidCareRecord & { can_edit: boolean }
type Editing =
  | { kind: "contacts"; item: KidEmergencyContact | null }
  | { kind: "authorised"; item: AuthorisedPickupView | null }
  | { kind: "restrictions"; item: KidPickupRestriction | null }

const CONTACT_FIELDS: FieldSpec[] = [
  { name: "name", label: "Name", kind: "text", required: true, max: 120 },
  { name: "relation", label: "Relation", kind: "text", placeholder: "e.g. Grandmother", max: 60 },
  { name: "phone", label: "Phone", kind: "text", required: true, placeholder: "+41 79 123 45 67", max: 30 },
  { name: "priority", label: "Priority", kind: "number", hint: "1 = call first" },
  { name: "notes", label: "Notes", kind: "textarea", max: 500 },
]
const pickupFields = (guardians: { id: string; name: string }[]): FieldSpec[] => [
  { name: "name", label: "Name", kind: "text", required: true, max: 120 },
  { name: "relation", label: "Relation", kind: "text", placeholder: "e.g. Nanny", max: 60 },
  { name: "phone", label: "Phone", kind: "text", max: 30 },
  { name: "id_check_note", label: "ID check", kind: "text", placeholder: "e.g. Ask for ID card", max: 300 },
  { name: "valid_from", label: "Valid from", kind: "date", required: true },
  { name: "valid_until", label: "Valid until", kind: "date", hint: "Leave empty for no end date" },
  { name: "created_by_parent_id", label: "Requested by", kind: "select", options: guardians.map((g) => [g.id, g.name] as const), span: 2 },
]
const restrictionFields = (guardians: { id: string; name: string }[]): FieldSpec[] => [
  { name: "person_name", label: "Person who must not collect the child", kind: "text", required: true, max: 120, span: 2 },
  { name: "parent_id", label: "Is this a guardian?", kind: "select", options: guardians.map((g) => [g.id, g.name] as const), hint: "Selecting a guardian removes them from the pickup list", span: 2 },
  { name: "note", label: "Note", kind: "textarea", placeholder: "e.g. Court order of 12/03/2026", max: 1000 },
]

const card = { padding: "16px 18px" } as const
const head = { display: "flex", alignItems: "center", gap: 8, marginBottom: 12, flexWrap: "wrap" } as const
const row = { display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 11, border: "1px solid var(--kh-border)", background: "var(--kh-ink-50)", flexWrap: "wrap" } as const
const small = { fontSize: 11.5, color: "var(--kh-ink-500)" } as const
const btn = { fontSize: 11.5, padding: "3px 9px", borderRadius: 7, border: "1px solid var(--kh-border)", background: "var(--kh-surface)", cursor: "pointer", color: "var(--kh-ink-600)" } as const
const today = () => new Date().toISOString().slice(0, 10)
const toValues = (fields: FieldSpec[], item: object | null, defaults: FormValues = {}): FormValues =>
  Object.fromEntries(fields.map((f) => {
    const v = (item as Record<string, unknown> | null)?.[f.name] ?? defaults[f.name]
    return [f.name, f.kind === "toggle" ? !!v : v == null ? "" : String(v)]
  }))

function PhotoButton({ kidId, pickupId, onDone }: { kidId: string; pickupId: string; onDone: (error: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  return (
    <>
      <input ref={ref} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={async (e) => {
        const file = e.target.files?.[0]
        if (!file) return
        setBusy(true)
        const fd = new FormData()
        fd.append("file", file)
        const r = await send(`/api/children/${kidId}/care/photo/${pickupId}`, "POST", fd)
        setBusy(false)
        if (ref.current) ref.current.value = ""
        onDone(r.error)
      }} />
      <button type="button" style={{ ...btn, display: "inline-flex", alignItems: "center", gap: 4 }} onClick={() => ref.current?.click()} disabled={busy}>
        {busy ? <Spinner size="sm" /> : <Camera size={11} />} Photo
      </button>
    </>
  )
}

export function PickupTab({ kidId, kidName }: { kidId: string; kidName: string }) {
  const [record, setRecord] = useState<CareData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await send<CareData>(`/api/children/${kidId}/care`)
    if (r.ok) { setRecord(r.data); setError(null) } else setError(r.error)
  }, [kidId])
  useEffect(() => {
    let cancelled = false
    send<CareData>(`/api/children/${kidId}/care`).then((r) => {
      if (cancelled) return
      if (r.ok) setRecord(r.data)
      else setError(r.error)
    })
    return () => { cancelled = true }
  }, [kidId])

  async function remove(kind: Editing["kind"], id: string, label: string) {
    if (!window.confirm(`Remove ${label}?`)) return
    const r = await send(`/api/children/${kidId}/care/${kind}/${id}`, "DELETE")
    setActionError(r.error)
    if (r.ok) load()
  }

  if (error) return <div className="kh-card" style={{ ...card, fontSize: 13, color: "var(--kh-ink-500)" }}>{error}</div>
  if (!record) return <div style={{ padding: 32, display: "flex", justifyContent: "center" }}><Spinner /></div>

  const guardians = record.guardians.map((g) => ({ id: g.id, name: g.name }))
  const canEdit = record.can_edit

  let modal: React.ReactNode = null
  if (editing) {
    const fields = editing.kind === "contacts" ? CONTACT_FIELDS : editing.kind === "authorised" ? pickupFields(guardians) : restrictionFields(guardians)
    const label = editing.kind === "contacts" ? "emergency contact" : editing.kind === "authorised" ? "authorised pickup" : "pickup restriction"
    const initial = toValues(fields, editing.item, editing.kind === "authorised" ? { valid_from: today() } : editing.kind === "contacts" ? { priority: String(record.emergency_contacts.length + 1) } : {})
    modal = (
      <RecordFormModal title={`${editing.item ? "Edit" : "Add"} ${label}`} sub={kidName} fields={fields} initial={initial}
        onClose={() => setEditing(null)}
        onSubmit={async (v) => {
          const r = editing.item
            ? await send(`/api/children/${kidId}/care/${editing.kind}/${editing.item.id}`, "PATCH", toPayload(fields, v, initial))
            : await send(`/api/children/${kidId}/care/${editing.kind}`, "POST", toPayload(fields, v))
          if (r.ok) load()
          return r.error
        }} />
    )
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {actionError && <div role="alert" style={{ padding: "8px 12px", background: "var(--kh-pink-bg)", borderRadius: 8, fontSize: 12.5, color: "var(--kh-pink-d)" }}>{actionError}</div>}

      {/* Restrictions first: safety-critical */}
      {(record.restrictions.length > 0 || canEdit) && (
        <div className="kh-card" style={{ ...card, borderColor: record.restrictions.length ? "#F5A3A3" : undefined }}>
          <div style={head}>
            <Ban size={14} style={{ color: "#B42318" }} />
            <span className="kh-card-title">Pickup restrictions</span>
            {canEdit && <button type="button" className="kh-btn" style={{ marginLeft: "auto", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 5 }} onClick={() => setEditing({ kind: "restrictions", item: null })}><Plus size={12} /> Add restriction</button>}
          </div>
          {record.restrictions.length === 0 ? <p style={{ margin: 0, fontSize: 13, color: "var(--kh-ink-400)" }}>No restrictions.</p> : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {record.restrictions.map((r) => (
                <div key={r.id} style={{ ...row, background: "#FDE2E2", borderColor: "#F5A3A3" }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: 13, color: "#B42318" }}>Do not release to {r.person_name}</div>
                    {r.note && <div style={{ fontSize: 12.5, color: "var(--kh-ink-700)", marginTop: 2 }}>{r.note}</div>}
                  </div>
                  {canEdit && (
                    <div style={{ display: "flex", gap: 6 }}>
                      <button type="button" style={btn} onClick={() => setEditing({ kind: "restrictions", item: r })}>Edit</button>
                      <button type="button" style={{ ...btn, color: "#B42318" }} onClick={() => remove("restrictions", r.id, `the restriction for ${r.person_name}`)}>Remove</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Who may collect the child */}
      <div className="kh-card" style={card}>
        <div style={head}>
          <span className="kh-card-title">Who can pick up</span>
          {canEdit && <button type="button" className="kh-btn" style={{ marginLeft: "auto", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 5 }} onClick={() => setEditing({ kind: "authorised", item: null })}><Plus size={12} /> Add authorised pickup</button>}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {record.guardians.map((g) => (
            <div key={g.id} style={{ ...row, opacity: g.restricted || !g.pick_up ? 0.6 : 1 }}>
              <span style={{ width: 40, height: 40, borderRadius: 9, background: "var(--kh-peach-bg)", color: "var(--kh-peach-d)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, flexShrink: 0 }}>{initialsFromName(g.name)}</span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{g.name}</div>
                <div style={small}>Guardian{g.phone_number ? ` · ${g.phone_number}` : ""}</div>
              </div>
              <span style={{ fontSize: 11, fontWeight: 600, color: g.restricted ? "#B42318" : g.pick_up ? "var(--kh-sage-d)" : "var(--kh-ink-500)" }}>
                {g.restricted ? "Restricted" : g.pick_up ? "Can pick up" : "Pickup not allowed"}
              </span>
            </div>
          ))}
          {record.authorised_pickups.map((p) => (
            <div key={p.id} style={{ ...row, opacity: p.is_valid_today ? 1 : 0.6 }}>
              {p.photo_url ? (
                // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from a private bucket
                <img src={p.photo_url} alt={`Photo of ${p.name}`} width={40} height={40} style={{ width: 40, height: 40, borderRadius: 9, objectFit: "cover", flexShrink: 0 }} />
              ) : (
                <span style={{ width: 40, height: 40, borderRadius: 9, background: "var(--kh-ink-50)", border: "1px dashed var(--kh-border)", color: "var(--kh-ink-500)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, flexShrink: 0 }}>{initialsFromName(p.name)}</span>
              )}
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{p.name}</div>
                <div style={small}>{[p.relation, p.phone].filter(Boolean).join(" · ") || "Authorised pickup"}</div>
                <div style={small}>
                  {p.valid_until ? `${formatDate(p.valid_from)} – ${formatDate(p.valid_until)}` : `From ${formatDate(p.valid_from)}`}
                  {!p.is_valid_today && " · not valid today"}
                  {p.id_check_note && ` · ID check: ${p.id_check_note}`}
                </div>
              </div>
              {canEdit && (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <PhotoButton kidId={kidId} pickupId={p.id} onDone={(err) => { setActionError(err); if (!err) load() }} />
                  <button type="button" style={btn} onClick={() => setEditing({ kind: "authorised", item: p })}>Edit</button>
                  <button type="button" style={{ ...btn, color: "#B42318" }} onClick={() => remove("authorised", p.id, p.name)}>Remove</button>
                </div>
              )}
            </div>
          ))}
          {record.guardians.length === 0 && record.authorised_pickups.length === 0 && (
            <p style={{ margin: 0, fontSize: 13, color: "#B42318" }}>Nobody can pick up this child yet.</p>
          )}
        </div>
      </div>

      {/* Emergency contacts */}
      <div className="kh-card" style={card}>
        <div style={head}>
          <Phone size={14} style={{ color: "var(--kh-ink-500)" }} />
          <span className="kh-card-title">Emergency contacts</span>
          {canEdit && <button type="button" className="kh-btn" style={{ marginLeft: "auto", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 5 }} onClick={() => setEditing({ kind: "contacts", item: null })}><Plus size={12} /> Add contact</button>}
        </div>
        {record.emergency_contacts.length === 0 ? <p style={{ margin: 0, fontSize: 13, color: "var(--kh-ink-400)" }}>No emergency contacts besides the guardians.</p> : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {record.emergency_contacts.map((c) => (
              <div key={c.id} style={row}>
                <span style={{ fontFamily: "var(--kh-font-mono)", fontSize: 12, color: "var(--kh-ink-500)", width: 18 }}>{c.priority}</span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{c.name}{c.relation ? <span style={{ fontWeight: 400, color: "var(--kh-ink-500)" }}> · {c.relation}</span> : null}</div>
                  <a href={`tel:${c.phone.replace(/[^+0-9]/g, "")}`} style={{ ...small, color: "var(--kh-peach-d)" }}>{c.phone}</a>
                  {c.notes && <div style={small}>{c.notes}</div>}
                </div>
                {canEdit && (
                  <div style={{ display: "flex", gap: 6 }}>
                    <button type="button" style={btn} onClick={() => setEditing({ kind: "contacts", item: c })}>Edit</button>
                    <button type="button" style={{ ...btn, color: "#B42318" }} onClick={() => remove("contacts", c.id, c.name)}>Remove</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      {modal}
    </div>
  )
}
