"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Modal, MBtn, MField, MGrid, MInput, MSelect } from "@/components/ui/Modal"
import { formatDate } from "@/components/ui/helper"
import {
  CONCERN_CATEGORY_LABELS, CONCERN_STATUSES, CONCERN_STATUS_LABELS, type ConcernStatus, type KesbContact,
} from "@/lib/child-protection"
import type { ChildProtectionSetup, ConcernListItem } from "@/app/api/modules/child_protection/child_protection.types"
import { ConcernStatusPill, ErrorBanner, MTextarea, api, errText } from "./cp-ui"

const TABS = ["Concerns", "Setup"] as const
type Tab = typeof TABS[number]

/** Owner + leads: every concern, and the setup (leads, KESB per location). */
export function ChildProtectionBoard() {
  const [tab, setTab] = useState<Tab>("Concerns")
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="kh-tabs">
        {TABS.map((t) => (
          <button key={t} type="button" className={`kh-tab${tab === t ? " kh-tab--active" : ""}`} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>
      {tab === "Concerns" ? <ConcernList /> : <SetupPanel />}
    </div>
  )
}

function ConcernList() {
  const router = useRouter()
  const [status, setStatus] = useState<ConcernStatus | "active" | "">("active")
  const [items, setItems] = useState<ConcernListItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    const q = status && status !== "active" ? `?status=${status}` : ""
    api<ConcernListItem[]>(`/api/child-protection/concerns${q}`)
      .then((r) => { if (alive) { setItems(r); setError(null) } })
      .catch((e) => { if (alive) setError(errText(e)) })
    return () => { alive = false }
  }, [status])

  const rows = (items ?? []).filter((c) => status !== "active" || c.status !== "closed")
  const counts = Object.fromEntries(CONCERN_STATUSES.map((s) => [s, (items ?? []).filter((c) => c.status === s).length])) as Record<ConcernStatus, number>

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <ErrorBanner error={error} />
      {status === "active" && items && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
          {(["open", "monitoring", "discussed_with_parents", "reported_to_kesb"] as const).map((s) => (
            <div key={s} className="kh-stat-card">
              <div className="kh-stat-label">{CONCERN_STATUS_LABELS[s]}</div>
              <div className="kh-stat-value">{counts[s]}</div>
            </div>
          ))}
        </div>
      )}
      <div className="kh-card" style={{ overflow: "hidden" }}>
        <div className="kh-card-header" style={{ flexWrap: "wrap", gap: 8 }}>
          <span className="kh-card-title">Concerns</span>
          <div style={{ width: 220 }}>
            <MSelect value={status} onChange={(e) => setStatus(e.target.value as ConcernStatus | "active" | "")}>
              <option value="active">Not closed</option>
              <option value="">All</option>
              {CONCERN_STATUSES.map((s) => <option key={s} value={s}>{CONCERN_STATUS_LABELS[s]}</option>)}
            </MSelect>
          </div>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table className="kh-table" style={{ minWidth: 640 }}>
            <thead>
              <tr><th>Observed</th><th>Child</th><th>Category</th><th>Status</th><th>Reported by</th></tr>
            </thead>
            <tbody>
              {!items && <tr><td colSpan={5} style={{ color: "var(--kh-ink-400)" }}>Loading…</td></tr>}
              {items && rows.length === 0 && <tr><td colSpan={5} style={{ color: "var(--kh-ink-400)" }}>No concerns.</td></tr>}
              {rows.map((c) => (
                <tr key={c.id} style={{ cursor: "pointer" }} onClick={() => router.push(`/dashboard/child-protection/${c.id}`)}>
                  <td style={{ whiteSpace: "nowrap" }}>{formatDate(c.observed_at)}</td>
                  <td>
                    <div style={{ fontWeight: 500 }}>{c.kid_name}</div>
                    {c.class_name && <div style={{ fontSize: 11.5, color: "var(--kh-ink-400)" }}>{c.class_name}</div>}
                  </td>
                  <td>{CONCERN_CATEGORY_LABELS[c.category]}</td>
                  <td><ConcernStatusPill status={c.status} /></td>
                  <td>{c.observed_by_name ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

function SetupPanel() {
  const [setup, setSetup] = useState<ChildProtectionSetup | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [leadIds, setLeadIds] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState<{ location: { id: string; name: string }; contact: KesbContact | null } | null>(null)

  useEffect(() => {
    let alive = true
    api<ChildProtectionSetup>("/api/child-protection/setup")
      .then((s) => { if (alive) { setSetup(s); setLeadIds(s.leads.map((l) => l.id)) } })
      .catch((e) => { if (alive) setError(errText(e)) })
    return () => { alive = false }
  }, [])

  async function saveLeads() {
    setSaving(true)
    setError(null)
    try {
      const s = await api<ChildProtectionSetup>("/api/child-protection/leads", "PUT", { user_ids: leadIds })
      setSetup(s)
      setLeadIds(s.leads.map((l) => l.id))
    } catch (e) {
      setError(errText(e))
    } finally {
      setSaving(false)
    }
  }

  async function saveContact(contact: KesbContact | null, locationId: string) {
    if (!setup) return
    const others = setup.kesb_contacts.filter((c) => c.location_id !== locationId)
    const s = await api<ChildProtectionSetup>("/api/child-protection/kesb-contacts", "PUT", { contacts: contact ? [...others, contact] : others })
    setSetup(s)
  }

  if (!setup) return error ? <ErrorBanner error={error} /> : <div style={{ color: "var(--kh-ink-400)", fontSize: 13 }}>Loading…</div>
  const leadsChanged = [...leadIds].sort().join() !== setup.leads.map((l) => l.id).sort().join()

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <ErrorBanner error={error} />
      <div className="kh-card" style={{ overflow: "hidden" }}>
        <div className="kh-card-header">
          <span className="kh-card-title">Child-protection leads</span>
          {setup.is_owner && <MBtn onClick={saveLeads} disabled={saving || !leadsChanged}>{saving ? "Saving…" : "Save leads"}</MBtn>}
        </div>
        <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 8, fontSize: 13 }}>
          <p style={{ margin: 0, color: "var(--kh-ink-500)", fontSize: 12.5 }}>
            The Owner and these people can read and work on concerns, and are notified of new ones. No role gives this access
            (not even Admin).{setup.is_owner ? "" : " Only the Owner can change this list."}
          </p>
          {setup.is_owner ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 6 }}>
              {setup.candidates.map((u) => (
                <label key={u.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", border: "1px solid var(--kh-border)", borderRadius: 8, cursor: "pointer" }}>
                  <input
                    type="checkbox" checked={leadIds.includes(u.id)}
                    onChange={(e) => setLeadIds((ids) => e.target.checked ? [...ids, u.id] : ids.filter((i) => i !== u.id))}
                  />
                  {u.name}
                </label>
              ))}
            </div>
          ) : setup.leads.length ? (
            <ul style={{ margin: 0, paddingLeft: 18 }}>{setup.leads.map((l) => <li key={l.id}>{l.name}</li>)}</ul>
          ) : (
            <div style={{ color: "var(--kh-ink-400)" }}>No leads named yet: only the Owner has access.</div>
          )}
        </div>
      </div>

      <div className="kh-card" style={{ overflow: "hidden" }}>
        <div className="kh-card-header"><span className="kh-card-title">KESB contact per location</span></div>
        <div style={{ overflowX: "auto" }}>
          <table className="kh-table" style={{ minWidth: 560 }}>
            <thead><tr><th>Location</th><th>KESB</th><th>Phone / email</th><th /></tr></thead>
            <tbody>
              {setup.locations.length === 0 && <tr><td colSpan={4} style={{ color: "var(--kh-ink-400)" }}>No locations yet (Settings → Locations).</td></tr>}
              {setup.locations.map((l) => {
                const c = setup.kesb_contacts.find((k) => k.location_id === l.id) ?? null
                return (
                  <tr key={l.id}>
                    <td style={{ fontWeight: 500 }}>{l.name}</td>
                    <td>{c ? <>{c.authority}{c.address && <div style={{ fontSize: 11.5, color: "var(--kh-ink-400)", whiteSpace: "pre-line" }}>{c.address}</div>}</> : <span style={{ color: "var(--kh-ink-400)" }}>Not set</span>}</td>
                    <td style={{ fontSize: 12.5 }}>{c ? [c.phone, c.email].filter(Boolean).join(" · ") || "—" : "—"}</td>
                    <td style={{ textAlign: "right" }}><button type="button" className="kh-btn" onClick={() => setEditing({ location: l, contact: c })}>{c ? "Edit" : "Add"}</button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <KesbModal
          location={editing.location} contact={editing.contact}
          onClose={() => setEditing(null)}
          onSave={async (c) => { await saveContact(c, editing.location.id); setEditing(null) }}
        />
      )}
    </div>
  )
}

function KesbModal({ location, contact, onClose, onSave }: {
  location: { id: string; name: string }; contact: KesbContact | null
  onClose: () => void; onSave: (c: KesbContact | null) => Promise<void>
}) {
  const [f, setF] = useState({
    authority: contact?.authority ?? "", address: contact?.address ?? "", phone: contact?.phone ?? "",
    email: contact?.email ?? "", notes: contact?.notes ?? "",
  })
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function run(c: KesbContact | null) {
    setSaving(true)
    setError(null)
    try { await onSave(c) } catch (e) { setError(errText(e)); setSaving(false) }
  }

  return (
    <Modal
      open onClose={onClose} title={`KESB for ${location.name}`} sub="Child and adult protection authority responsible for this location"
      footer={<>
        {contact && <MBtn variant="ghost" onClick={() => run(null)} disabled={saving}>Remove</MBtn>}
        <MBtn variant="secondary" onClick={onClose}>Cancel</MBtn>
        <MBtn onClick={() => run({ location_id: location.id, authority: f.authority, address: f.address || null, phone: f.phone || null, email: f.email || null, notes: f.notes || null })} disabled={saving || !f.authority.trim()}>
          {saving ? "Saving…" : "Save"}
        </MBtn>
      </>}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
        <ErrorBanner error={error} />
        <MField label="Authority" required><MInput value={f.authority} onChange={(e) => setF({ ...f, authority: e.target.value })} placeholder="KESB …" /></MField>
        <MField label="Address" optional><MTextarea rows={2} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></MField>
        <MGrid>
          <MField label="Phone" optional><MInput value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></MField>
          <MField label="Email" optional><MInput type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></MField>
        </MGrid>
        <MField label="Notes" optional hint="E.g. on-call number, how they want reports sent."><MTextarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></MField>
      </div>
    </Modal>
  )
}
