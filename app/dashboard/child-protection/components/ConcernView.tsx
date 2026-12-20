"use client"

import { useEffect, useState } from "react"
import { Modal, MBtn, MDateInput, MField, MGrid, MInput, MSegmented } from "@/components/ui/Modal"
import { formatDate, formatDateTime, formatFileSize, formatTime } from "@/components/ui/helper"
import {
  ATTACHMENT_MAX_FILES, CONCERN_CATEGORY_LABELS, CONCERN_STATUS_LABELS, DECISIONS, DECISION_LABELS, ENTRY_TYPE_LABELS,
  MANUAL_ENTRY_TYPES, type Decision, type ManualEntryType,
} from "@/lib/child-protection"
import type { ConcernDetail, ConcernEntryView } from "@/app/api/modules/child_protection/child_protection.types"
import type { SensitiveAccessEntry } from "@/app/api/modules/sensitive_access/sensitive_access.types"
import { ConcernStatusPill, ErrorBanner, MTextarea, MTimeInput, Notice, api, errText, label, nowParts, toIso } from "./cp-ui"

type Dialog = "entry" | "decision" | "close" | "reopen" | null

/** One concern: the facts, the guided flow (facts → consult → decision), the history. */
export function ConcernView({ id }: { id: string }) {
  const [d, setD] = useState<ConcernDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [entryType, setEntryType] = useState<ManualEntryType>("note")

  useEffect(() => {
    let alive = true
    api<ConcernDetail>(`/api/child-protection/concerns/${id}`)
      .then((r) => { if (alive) setD(r) })
      .catch((e) => { if (alive) setError(errText(e)) })
    return () => { alive = false }
  }, [id])

  if (!d) return error ? <ErrorBanner error={error} /> : <div style={{ color: "var(--kh-ink-400)", fontSize: 13 }}>Loading…</div>
  const c = d.concern
  const closed = c.status === "closed"
  const consulted = d.steps.find((s) => s.key === "consult")?.done ?? false
  const done = (next: ConcernDetail) => { setD(next); setDialog(null) }
  const openEntry = (t: ManualEntryType) => { setEntryType(t); setDialog("entry") }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <ErrorBanner error={error} />
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <h1 className="kh-h1" style={{ margin: 0 }}>{d.kid.name}</h1>
        <ConcernStatusPill status={c.status} />
        <span style={{ fontSize: 12.5, color: "var(--kh-ink-500)" }}>
          {[d.kid.class_name, d.kid.location_name, CONCERN_CATEGORY_LABELS[c.category]].filter(Boolean).join(" · ")}
        </span>
      </div>

      {/* Guided flow */}
      <div className="kh-card" style={{ padding: 14 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
          {d.steps.map((s, i) => (
            <div key={s.key} style={{
              border: "1px solid var(--kh-border)", borderRadius: 10, padding: "10px 12px",
              background: s.done ? "#EAF3EC" : "var(--kh-surface)",
            }}>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: s.done ? "#2E5E3A" : "var(--kh-ink-800)" }}>{s.done ? "✓" : i + 1}. {s.label}</div>
              <div style={{ fontSize: 11.5, color: "var(--kh-ink-500)", marginTop: 3 }}>{s.hint}</div>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
          {!closed && <MBtn variant={consulted ? "secondary" : "primary"} onClick={() => openEntry("consultation")}>Record consultation</MBtn>}
          {!closed && <MBtn variant={consulted ? "primary" : "secondary"} onClick={() => setDialog("decision")} disabled={!consulted}>Decide</MBtn>}
          {!closed && <MBtn variant="secondary" onClick={() => openEntry("parent_meeting")}>Meeting with parents</MBtn>}
          <MBtn variant="secondary" onClick={() => openEntry("note")}>Add note</MBtn>
          {closed ? <MBtn variant="secondary" onClick={() => setDialog("reopen")}>Reopen</MBtn> : <MBtn variant="ghost" onClick={() => setDialog("close")}>Close concern</MBtn>}
        </div>
        {!consulted && !closed && <div style={{ fontSize: 11.5, color: "var(--kh-ink-400)", marginTop: 8 }}>A decision needs a recorded consultation first.</div>}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14, alignItems: "start" }}>
        {/* Facts (immutable) */}
        <div className="kh-card" style={{ overflow: "hidden" }}>
          <div className="kh-card-header"><span className="kh-card-title">Facts as reported</span></div>
          <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 12, fontSize: 13, lineHeight: 1.55 }}>
            <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
              <div><div style={label}>Observed</div>{formatDate(c.observed_at)} {formatTime(c.observed_at)}</div>
              <div><div style={label}>Reported by</div>{d.observed_by_name ?? "—"}</div>
              <div><div style={label}>Received</div>{formatDate(c.created_at)}</div>
            </div>
            <div><div style={label}>What was seen or heard</div><div style={{ whiteSpace: "pre-wrap" }}>{c.description}</div></div>
            {c.child_statements && <div><div style={label}>The child&apos;s own words</div><blockquote style={{ margin: 0, paddingLeft: 10, borderLeft: "3px solid var(--kh-border)", whiteSpace: "pre-wrap" }}>{c.child_statements}</blockquote></div>}
            {c.actions_taken && <div><div style={label}>Actions taken</div><div style={{ whiteSpace: "pre-wrap" }}>{c.actions_taken}</div></div>}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="kh-card" style={{ overflow: "hidden" }}>
            <div className="kh-card-header"><span className="kh-card-title">Where it stands</span></div>
            <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 8, fontSize: 13 }}>
              <div><div style={label}>Status</div>{CONCERN_STATUS_LABELS[c.status]}</div>
              {c.kesb_reported_at && <div><div style={label}>Reported to the KESB</div>{formatDate(c.kesb_reported_at)}{c.kesb_reference ? ` · Ref. ${c.kesb_reference}` : ""}</div>}
              {c.closed_reason && <div><div style={label}>Closed because</div><div style={{ whiteSpace: "pre-wrap" }}>{c.closed_reason}</div></div>}
            </div>
          </div>
          <KesbCard detail={d} />
        </div>
      </div>

      {/* History (append-only) */}
      <div className="kh-card" style={{ overflow: "hidden" }}>
        <div className="kh-card-header"><span className="kh-card-title">History</span></div>
        <div style={{ padding: "6px 16px 14px" }}>
          {d.entries.length === 0 && <div style={{ color: "var(--kh-ink-400)", fontSize: 13, padding: "8px 0" }}>Nothing recorded yet. Start with a consultation.</div>}
          {[...d.entries].reverse().map((e) => <EntryRow key={e.id} concernId={c.id} entry={e} />)}
        </div>
      </div>

      <AccessLog concernId={c.id} />

      {dialog === "entry" && <EntryModal concernId={c.id} type={entryType} closed={closed} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === "decision" && <DecisionModal detail={d} onClose={() => setDialog(null)} onDone={done} />}
      {(dialog === "close" || dialog === "reopen") && <StatusModal concernId={c.id} mode={dialog} onClose={() => setDialog(null)} onDone={done} />}
    </div>
  )
}

function KesbCard({ detail }: { detail: ConcernDetail }) {
  const k = detail.kesb_contact
  return (
    <div className="kh-card" style={{ overflow: "hidden" }}>
      <div className="kh-card-header"><span className="kh-card-title">KESB{detail.kid.location_name ? ` · ${detail.kid.location_name}` : ""}</span></div>
      <div style={{ padding: "12px 16px", fontSize: 13, lineHeight: 1.55 }}>
        {k ? (
          <>
            <div style={{ fontWeight: 600 }}>{k.authority}</div>
            {k.address && <div style={{ whiteSpace: "pre-line" }}>{k.address}</div>}
            {k.phone && <div>Phone: <a href={`tel:${k.phone}`}>{k.phone}</a></div>}
            {k.email && <div>Email: <a href={`mailto:${k.email}`}>{k.email}</a></div>}
            {k.notes && <div style={{ color: "var(--kh-ink-500)", fontSize: 12, marginTop: 4, whiteSpace: "pre-wrap" }}>{k.notes}</div>}
          </>
        ) : (
          <div style={{ color: "var(--kh-ink-400)" }}>
            {detail.kid.location_id ? "No KESB contact for this location yet: add it under Child protection → Setup." : "The child has no class with a location, so no KESB contact can be shown."}
          </div>
        )}
      </div>
    </div>
  )
}

function EntryRow({ concernId, entry }: { concernId: string; entry: ConcernEntryView }) {
  const [error, setError] = useState<string | null>(null)
  async function open(index: number) {
    setError(null)
    try {
      const { url } = await api<{ url: string }>(`/api/child-protection/concerns/${concernId}/entries/${entry.id}/files/${index}`)
      window.open(url, "_blank", "noopener,noreferrer")
    } catch (e) {
      setError(errText(e))
    }
  }
  return (
    <div style={{ borderBottom: "1px solid var(--kh-border)", padding: "10px 0", display: "flex", flexDirection: "column", gap: 4 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "baseline", fontSize: 12 }}>
        <strong style={{ fontSize: 12.5 }}>{entry.decision ? `Decision: ${DECISION_LABELS[entry.decision]}` : ENTRY_TYPE_LABELS[entry.entry_type]}</strong>
        <span style={{ color: "var(--kh-ink-500)" }}>{formatDate(entry.occurred_at)} {formatTime(entry.occurred_at)} · {entry.author_name ?? "—"}</span>
        {entry.to_status && <span style={{ color: "var(--kh-ink-500)" }}>· {entry.from_status ? `${CONCERN_STATUS_LABELS[entry.from_status]} → ` : ""}{CONCERN_STATUS_LABELS[entry.to_status]}</span>}
      </div>
      {entry.participants && <div style={{ fontSize: 12, color: "var(--kh-ink-500)" }}>With: {entry.participants}</div>}
      <div style={{ fontSize: 13, whiteSpace: "pre-wrap", lineHeight: 1.55 }}>{entry.body}</div>
      {entry.attachments.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {entry.attachments.map((a) => (
            <button key={a.index} type="button" className="kh-btn" style={{ fontSize: 11.5 }} onClick={() => open(a.index)}>
              📎 {a.name} · {formatFileSize(a.size)}
            </button>
          ))}
        </div>
      )}
      <ErrorBanner error={error} />
    </div>
  )
}

function AccessLog({ concernId }: { concernId: string }) {
  const [rows, setRows] = useState<SensitiveAccessEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  async function load() {
    try { setRows(await api<SensitiveAccessEntry[]>(`/api/child-protection/concerns/${concernId}/access-log`)) } catch (e) { setError(errText(e)) }
  }
  return (
    <div className="kh-card" style={{ overflow: "hidden" }}>
      <div className="kh-card-header">
        <span className="kh-card-title">Access log</span>
        {!rows && <button type="button" className="kh-btn" onClick={load}>Show</button>}
      </div>
      <ErrorBanner error={error} />
      {rows && (
        <div style={{ overflowX: "auto" }}>
          <table className="kh-table" style={{ minWidth: 420 }}>
            <thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}><td style={{ whiteSpace: "nowrap" }}>{formatDateTime(r.created_at)}</td><td>{r.user_name ?? "—"}</td><td>{r.action} · {r.context.replace(/_/g, " ")}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function FilesInput({ files, onChange }: { files: File[]; onChange: (f: File[]) => void }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <input
        type="file" multiple accept="application/pdf,image/jpeg,image/png,image/heic,image/webp"
        onChange={(e) => onChange([...files, ...Array.from(e.target.files ?? [])].slice(0, ATTACHMENT_MAX_FILES))}
        style={{ fontSize: 12.5 }}
      />
      {files.map((f, i) => (
        <div key={i} style={{ fontSize: 12, display: "flex", gap: 8, alignItems: "center" }}>
          {f.name} · {formatFileSize(f.size)}
          <button type="button" className="kh-btn" style={{ fontSize: 11 }} onClick={() => onChange(files.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
    </div>
  )
}

function formData(data: unknown, files: File[]): FormData {
  const fd = new FormData()
  fd.append("data", JSON.stringify(data))
  for (const f of files) fd.append("files", f)
  return fd
}

const ENTRY_HINT: Record<ManualEntryType, string> = {
  note: "Anything worth keeping on record. Entries can't be edited or deleted later.",
  consultation: "Step 2: who you consulted (another lead, a specialist service…) and what came out of it.",
  parent_meeting: "Who took part, what was said, what was agreed.",
}

function EntryModal({ concernId, type, closed, onClose, onDone }: {
  concernId: string; type: ManualEntryType; closed: boolean; onClose: () => void; onDone: (d: ConcernDetail) => void
}) {
  const start = nowParts()
  const [t, setT] = useState<ManualEntryType>(type)
  const [date, setDate] = useState(start.date)
  const [time, setTime] = useState(start.time)
  const [participants, setParticipants] = useState("")
  const [body, setBody] = useState("")
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const types = closed ? (["note"] as ManualEntryType[]) : [...MANUAL_ENTRY_TYPES]

  async function save() {
    const occurred_at = toIso(date, time)
    if (!occurred_at) return setError("Enter the date and time")
    setSaving(true)
    setError(null)
    try {
      onDone(await api<ConcernDetail>(`/api/child-protection/concerns/${concernId}/entries`, "POST",
        formData({ entry_type: t, occurred_at, body, participants: participants || null }, files)))
    } catch (e) {
      setError(errText(e))
      setSaving(false)
    }
  }

  return (
    <Modal
      open onClose={onClose} title={ENTRY_TYPE_LABELS[t]} sub={ENTRY_HINT[t]} width={600}
      footer={<><MBtn variant="secondary" onClick={onClose}>Cancel</MBtn><MBtn onClick={save} disabled={saving || !body.trim()}>{saving ? "Saving…" : "Save"}</MBtn></>}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
        <ErrorBanner error={error} />
        {types.length > 1 && (
          <MSegmented
            options={types.map((x) => ENTRY_TYPE_LABELS[x])} value={ENTRY_TYPE_LABELS[t]}
            onChange={(v) => setT(types.find((x) => ENTRY_TYPE_LABELS[x] === v) ?? "note")}
          />
        )}
        <MGrid>
          <MField label="Date" required><MDateInput value={date} onChange={setDate} required /></MField>
          <MField label="Time" required><MTimeInput value={time} onChange={setTime} /></MField>
        </MGrid>
        {t !== "note" && <MField label="Participants" optional><MInput value={participants} onChange={(e) => setParticipants(e.target.value)} maxLength={500} /></MField>}
        <MField label={t === "note" ? "Note" : "What was discussed and agreed"} required>
          <MTextarea rows={6} value={body} onChange={(e) => setBody(e.target.value)} maxLength={10000} />
        </MField>
        <MField label="Attachments" optional hint={`PDF or images, up to ${ATTACHMENT_MAX_FILES} files, 20 MB each. Stored in a separate private store.`}>
          <FilesInput files={files} onChange={setFiles} />
        </MField>
      </div>
    </Modal>
  )
}

function DecisionModal({ detail, onClose, onDone }: { detail: ConcernDetail; onClose: () => void; onDone: (d: ConcernDetail) => void }) {
  const [decision, setDecision] = useState<Decision>("monitor")
  const [reasoning, setReasoning] = useState("")
  const [reportedAt, setReportedAt] = useState(nowParts().date)
  const [reference, setReference] = useState("")
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const kesb = decision === "report_to_kesb"

  async function save() {
    setSaving(true)
    setError(null)
    try {
      onDone(await api<ConcernDetail>(`/api/child-protection/concerns/${detail.concern.id}/decision`, "POST", formData({
        decision, reasoning,
        kesb_reported_at: kesb ? reportedAt : null,
        kesb_reference: kesb ? reference || null : null,
      }, files)))
    } catch (e) {
      setError(errText(e))
      setSaving(false)
    }
  }

  return (
    <Modal
      open onClose={onClose} title="Decision" sub="Step 3: what happens next, and why" width={620}
      footer={<><MBtn variant="secondary" onClick={onClose}>Cancel</MBtn><MBtn onClick={save} disabled={saving || !reasoning.trim()}>{saving ? "Saving…" : "Record decision"}</MBtn></>}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
        <ErrorBanner error={error} />
        <MSegmented options={DECISIONS.map((x) => DECISION_LABELS[x])} value={DECISION_LABELS[decision]} onChange={(v) => setDecision(DECISIONS.find((x) => DECISION_LABELS[x] === v) ?? "monitor")} />
        {decision === "monitor" && <Notice tone="info">Keep observing and record what you see. Set a date to look at it again together.</Notice>}
        {decision === "talk_to_parents" && <Notice tone="info">Only if talking to the parents doesn&apos;t put the child at risk. Record the meeting afterwards (Meeting with parents).</Notice>}
        {kesb && (
          <>
            <Notice>
              {detail.kesb_contact
                ? <>Report to <strong>{detail.kesb_contact.authority}</strong>{detail.kesb_contact.phone ? ` · ${detail.kesb_contact.phone}` : ""}{detail.kesb_contact.email ? ` · ${detail.kesb_contact.email}` : ""}.</>
                : <>No KESB contact is set for this child&apos;s location (Child protection → Setup).</>}
              {" "}Record the date of the report; add the KESB reference when you have it.
            </Notice>
            <MGrid>
              <MField label="Reported on" required><MDateInput value={reportedAt} onChange={setReportedAt} required /></MField>
              <MField label="KESB reference" optional><MInput value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} /></MField>
            </MGrid>
          </>
        )}
        <MField label="Reasoning" required hint="Why this decision: the facts it rests on and what was weighed.">
          <MTextarea rows={6} value={reasoning} onChange={(e) => setReasoning(e.target.value)} maxLength={10000} />
        </MField>
        <MField label="Attachments" optional hint="E.g. a copy of the report sent to the KESB.">
          <FilesInput files={files} onChange={setFiles} />
        </MField>
      </div>
    </Modal>
  )
}

function StatusModal({ concernId, mode, onClose, onDone }: { concernId: string; mode: "close" | "reopen"; onClose: () => void; onDone: (d: ConcernDetail) => void }) {
  const [reason, setReason] = useState("")
  const [to, setTo] = useState<"open" | "monitoring">("open")
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function save() {
    setSaving(true)
    setError(null)
    try {
      onDone(await api<ConcernDetail>(`/api/child-protection/concerns/${concernId}/status`, "POST", { status: mode === "close" ? "closed" : to, reason }))
    } catch (e) {
      setError(errText(e))
      setSaving(false)
    }
  }

  return (
    <Modal
      open onClose={onClose} title={mode === "close" ? "Close concern" : "Reopen concern"} sub="The reason is kept in the history"
      footer={<><MBtn variant="secondary" onClick={onClose}>Cancel</MBtn><MBtn onClick={save} disabled={saving || !reason.trim()}>{saving ? "Saving…" : mode === "close" ? "Close" : "Reopen"}</MBtn></>}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
        <ErrorBanner error={error} />
        {mode === "reopen" && (
          <MSegmented options={["Open", "Monitoring"]} value={to === "open" ? "Open" : "Monitoring"} onChange={(v) => setTo(v === "Open" ? "open" : "monitoring")} />
        )}
        <MField label="Reason" required><MTextarea rows={4} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} /></MField>
      </div>
    </Modal>
  )
}
