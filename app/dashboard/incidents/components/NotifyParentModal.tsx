"use client"

import { useEffect, useState } from "react"
import { Copy, Send } from "lucide-react"
import { MBtn, MField, MSelect, Modal } from "@/components/ui/Modal"
import { NOTIFIED_METHODS, NOTIFIED_METHOD_LABELS, type IncidentView, type NotifiedMethod } from "@/app/api/modules/incidents/incidents.types"
import { formatDate } from "@/components/ui/helper"

type Guardian = { id: string; name: string }

/** Record how the parent was told, and create their 14-day acknowledgement link. */
export function NotifyParentModal({ classId, incident, onClose, onDone }: {
  classId: string
  incident: IncidentView
  onClose: () => void
  onDone: (i: IncidentView) => void
}) {
  const [guardians, setGuardians] = useState<Guardian[] | null>(null)
  const [parentId, setParentId] = useState("")
  const [method, setMethod] = useState<NotifiedMethod>("in_person")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [link, setLink] = useState<{ url: string; expiresAt: string; emailed: boolean } | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let alive = true
    fetch(`/api/children/${incident.kid_id}/care`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive) return
        const list: Guardian[] = (d?.guardians ?? []).map((g: Guardian) => ({ id: g.id, name: g.name }))
        setGuardians(list)
        setParentId((p) => p || list[0]?.id || "")
      })
    return () => { alive = false }
  }, [incident.kid_id])

  async function send() {
    if (!parentId) return setError("Pick a guardian.")
    setSaving(true); setError(null)
    const res = await fetch(`/api/classes/${classId}/incidents/${incident.id}/transition`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "notify", method, parent_id: parentId }),
    })
    const body = await res.json().catch(() => ({}))
    setSaving(false)
    if (!res.ok) return setError(body.error ?? "Could not record the notification.")
    setLink(body.link)
    onDone(body.incident)
  }

  async function copy() {
    if (!link) return
    await navigator.clipboard.writeText(link.url).catch(() => {})
    setCopied(true)
  }

  return (
    <Modal open onClose={onClose} title="Notify parent" sub={incident.kid_name ?? undefined} icon={<Send size={15} />} width={520}
      footer={link ? <MBtn onClick={onClose}>Done</MBtn> : (
        <>
          <MBtn variant="secondary" onClick={onClose}>Cancel</MBtn>
          <MBtn onClick={send} disabled={saving || !guardians?.length}>{saving ? "Saving…" : "Record & create link"}</MBtn>
        </>
      )}>
      {link ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13, color: "var(--kh-ink-700)" }}>
          <p style={{ margin: 0 }}>
            {link.emailed ? "The link was emailed to the parent." : "Share this link with the parent."} They can read the report and confirm with
            {" "}“I have read this report”. The link works once and expires on {formatDate(link.expiresAt)}.
          </p>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input readOnly value={link.url} onFocus={(e) => e.currentTarget.select()} aria-label="Acknowledgement link"
              style={{ flex: 1, minWidth: 0, padding: "8px 10px", border: "1px solid var(--kh-border)", borderRadius: 8, fontSize: 12, fontFamily: "var(--kh-font-mono)" }} />
            <button type="button" className="kh-btn" onClick={copy} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><Copy size={13} />{copied ? "Copied" : "Copy"}</button>
          </div>
        </div>
      ) : (
        <div className="kh-field-grid">
          <MField label="Guardian" required hint="They confirm they have read the report.">
            <MSelect value={parentId} onChange={(e) => setParentId(e.target.value)} disabled={!guardians}>
              {!guardians && <option>Loading…</option>}
              {guardians?.length === 0 && <option value="">No guardians on file</option>}
              {guardians?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </MSelect>
          </MField>
          <MField label="How were they told?" required>
            <MSelect value={method} onChange={(e) => setMethod(e.target.value as NotifiedMethod)}>
              {NOTIFIED_METHODS.map((m) => <option key={m} value={m}>{NOTIFIED_METHOD_LABELS[m]}</option>)}
            </MSelect>
          </MField>
          {error && <div role="alert" style={{ gridColumn: "1 / -1", padding: "8px 12px", background: "var(--kh-pink-bg)", borderRadius: 8, fontSize: 12, color: "var(--kh-pink-d)" }}>{error}</div>}
        </div>
      )}
    </Modal>
  )
}
