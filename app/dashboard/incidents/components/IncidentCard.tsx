"use client"

import { useState } from "react"
import Link from "next/link"
import { FileText, Lock, Paperclip, Trash2 } from "lucide-react"
import { initialsFromName } from "@/components/ui/helper"
import { Spinner } from "@/components/ui/Spinner"
import { INCIDENT_TYPE_LABELS, NOTIFIED_METHOD_LABELS, type IncidentAttachment, type IncidentView } from "@/app/api/modules/incidents/incidents.types"
import { SeverityPill, StatusPill } from "./IncidentBadges"
import { formatDateTimeDMY } from "./format"

const muted = { fontSize: 11.5, color: "var(--kh-ink-500)" } as const
const small = { fontSize: 11.5, padding: "4px 10px" } as const

function Detail({ label, value }: { label: string; value: string | null }) {
  if (!value) return null
  return <div style={{ fontSize: 12.5, color: "var(--kh-ink-700)", marginTop: 6, whiteSpace: "pre-wrap" }}><span style={{ fontWeight: 600 }}>{label}: </span>{value}</div>
}

/**
 * One incident. With classId (class tab) it shows the workflow actions the server allows
 * (incident.actions); without, it is read-only (child profile).
 */
export function IncidentCard({ incident: i, classId, onChanged, onDeleted, onEdit, onNotify, showKid = true }: {
  incident: IncidentView
  classId?: string
  onChanged?: (i: IncidentView) => void
  onDeleted?: (id: string) => void
  onEdit?: (i: IncidentView) => void
  onNotify?: (i: IncidentView) => void
  showKid?: boolean
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [files, setFiles] = useState<IncidentAttachment[] | null>(null)
  const interactive = !!classId
  const base = classId ? `/api/classes/${classId}/incidents/${i.id}` : ""

  async function transition(action: "submit" | "review" | "close") {
    setBusy(action); setError(null)
    const res = await fetch(`${base}/transition`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) })
    const body = await res.json().catch(() => ({}))
    setBusy(null)
    if (!res.ok) return setError(body.error ?? "Could not update the incident.")
    onChanged?.(body.incident)
  }

  async function remove() {
    if (!confirm("Delete this incident report? This can't be undone.")) return
    setBusy("delete"); setError(null)
    const res = await fetch(base, { method: "DELETE" })
    setBusy(null)
    if (!res.ok) return setError((await res.json().catch(() => ({}))).error ?? "Could not delete.")
    onDeleted?.(i.id)
  }

  async function loadFiles() {
    setBusy("files"); setError(null)
    const res = await fetch(`${base}/attachments`, { cache: "no-store" })
    const body = await res.json().catch(() => [])
    setBusy(null)
    if (!res.ok) return setError(body.error ?? "Could not load attachments.")
    setFiles(body)
  }

  async function upload(file: File) {
    setBusy("upload"); setError(null)
    const fd = new FormData()
    fd.append("file", file)
    const res = await fetch(`${base}/attachments`, { method: "POST", body: fd })
    const body = await res.json().catch(() => ({}))
    setBusy(null)
    if (!res.ok) return setError(body.error ?? "Could not attach the file.")
    setFiles((f) => [...(f ?? []), body])
  }

  async function removeFile(docId: string) {
    setBusy(`file-${docId}`)
    const res = await fetch(`${base}/attachments/${docId}`, { method: "DELETE" })
    setBusy(null)
    if (res.ok) setFiles((f) => (f ?? []).filter((x) => x.id !== docId))
  }

  const a = i.actions
  return (
    <div className="kh-card" style={{ padding: "14px 16px", borderColor: i.severity === "serious" ? "var(--kh-pink-l)" : undefined }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        {showKid && (
          <>
            <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 26, height: 26, borderRadius: 7, background: "var(--kh-peach-bg)", color: "var(--kh-peach-d)", fontSize: 10, fontWeight: 700, flexShrink: 0 }}>
              {initialsFromName(i.kid_name ?? "?")}
            </span>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--kh-ink-900)" }}>{i.kid_name ?? "Unknown child"}</span>
          </>
        )}
        <span style={muted}>{INCIDENT_TYPE_LABELS[i.incident_type]}</span>
        <SeverityPill severity={i.severity} />
        <StatusPill status={i.status} />
        <span style={{ marginLeft: "auto", fontSize: 10.5, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)" }}>{formatDateTimeDMY(i.occurred_at)}</span>
      </div>

      {i.details_hidden ? (
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 9, fontSize: 12.5, color: "var(--kh-ink-500)" }}>
          <Lock size={12} /> Health details are only visible with the Incident health details permission.
        </div>
      ) : (
        <>
          <div style={{ fontSize: 13, color: "var(--kh-ink-800)", lineHeight: 1.6, marginTop: 9, whiteSpace: "pre-wrap" }}>{i.description}</div>
          <Detail label="First aid" value={i.first_aid_given} />
          <Detail label="Action taken" value={i.action_taken} />
          {i.follow_up_needed && <Detail label="Follow-up" value={i.follow_up_notes || "Needed"} />}
          <Detail label="Parent's comment" value={i.parent_ack_comment} />
        </>
      )}
      <Detail label="Where" value={i.location_text} />

      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 10, ...muted, color: "var(--kh-ink-400)" }}>
        <span>Reported by {i.reported_by_name ?? "Unknown"}</span>
        {i.reviewed_at && <span>Reviewed by {i.reviewed_by_name ?? "—"} {formatDateTimeDMY(i.reviewed_at)}</span>}
        {i.notified_at
          ? <span style={{ color: "var(--kh-sage-d)" }}>Parent notified {formatDateTimeDMY(i.notified_at)}{i.notified_method ? ` (${NOTIFIED_METHOD_LABELS[i.notified_method]})` : ""}</span>
          : i.status !== "draft" && <span style={{ color: "#C0392B" }}>Parent not yet notified</span>}
        {i.parent_ack_at && <span style={{ color: "var(--kh-sage-d)" }}>Acknowledged by {i.parent_ack_by_name ?? "parent"} {formatDateTimeDMY(i.parent_ack_at)}</span>}
      </div>

      {files && (
        <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 4 }}>
          {files.length === 0 && <span style={muted}>No attachments.</span>}
          {files.map((f) => (
            <div key={f.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}>
              <Paperclip size={12} />
              {f.url ? <a href={f.url} target="_blank" rel="noreferrer" style={{ color: "var(--kh-peach-d)" }}>{f.name}</a> : f.name}
              {a.attach && (
                <button type="button" onClick={() => removeFile(f.id)} disabled={busy === `file-${f.id}`} aria-label={`Remove ${f.name}`}
                  style={{ background: "none", border: "none", color: "var(--kh-ink-300)", cursor: "pointer", display: "flex" }}><Trash2 size={12} /></button>
              )}
            </div>
          ))}
        </div>
      )}

      {error && <div role="alert" style={{ marginTop: 8, fontSize: 12, color: "#B42318" }}>{error}</div>}

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 12, alignItems: "center" }}>
        {interactive && a.submit && <button type="button" className="kh-btn kh-btn--primary" style={small} disabled={!!busy} onClick={() => transition("submit")}>Submit</button>}
        {interactive && a.review && <button type="button" className="kh-btn kh-btn--primary" style={small} disabled={!!busy} onClick={() => transition("review")}>Mark reviewed</button>}
        {interactive && a.notify && <button type="button" className="kh-btn kh-btn--primary" style={small} disabled={!!busy} onClick={() => onNotify?.(i)}>{i.notified_at ? "Resend parent link" : "Notify parent"}</button>}
        {interactive && a.close && <button type="button" className="kh-btn kh-btn--primary" style={small} disabled={!!busy} onClick={() => transition("close")}>Close</button>}
        {interactive && a.edit && <button type="button" className="kh-btn" style={small} disabled={!!busy} onClick={() => onEdit?.(i)}>Edit</button>}
        {interactive && !i.details_hidden && (
          <button type="button" className="kh-btn" style={small} disabled={!!busy} onClick={loadFiles}>
            {busy === "files" ? <Spinner size="sm" /> : <Paperclip size={12} />} {files ? "Refresh files" : "Attachments"}
          </button>
        )}
        {interactive && a.attach && files && (
          <label className="kh-btn" style={{ ...small, cursor: "pointer" }}>
            {busy === "upload" ? "Uploading…" : "Add file"}
            <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf" hidden
              onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = "" }} />
          </label>
        )}
        <Link href={`/dashboard/incidents/${i.id}`} className="kh-btn" style={{ ...small, display: "inline-flex", alignItems: "center", gap: 5, textDecoration: "none" }}>
          <FileText size={12} /> Report / PDF
        </Link>
        {interactive && a.delete && (
          <button type="button" onClick={remove} disabled={!!busy} title="Delete incident" aria-label="Delete incident"
            style={{ marginLeft: "auto", background: "none", border: "none", color: "var(--kh-ink-300)", cursor: "pointer", display: "flex" }}>
            {busy === "delete" ? <Spinner size="sm" /> : <Trash2 size={13} />}
          </button>
        )}
      </div>
    </div>
  )
}
