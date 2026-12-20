"use client"

import { useEffect, useRef, useState } from "react"
import { Lock, Paperclip, Plus, Trash2 } from "lucide-react"
import { CheckStatusPill } from "@/app/components/dashboard/compliance/CheckStatusPill"
import { formatDate } from "@/components/ui/helper"
import { CRIMINAL_RECORD_RESULT_LABELS, STAFF_CHECK_LABELS, isCriminalRecordType } from "@/lib/staff-compliance"
import type { ComplianceItemView, StaffComplianceView } from "@/app/api/modules/staff_compliance/staff_compliance.types"
import type { SensitiveAccessEntry } from "@/app/api/modules/sensitive_access/sensitive_access.types"
import { CheckModal, draftFrom, newDraft, type CheckDraft } from "./CheckModal"

export function ComplianceTab({ userId, canEdit, canDelete }: { userId: string; canEdit: boolean; canDelete: boolean }) {
  const [data, setData] = useState<StaffComplianceView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [draft, setDraft] = useState<CheckDraft | null>(null)
  const [log, setLog] = useState<SensitiveAccessEntry[] | null>(null)
  const [busy, setBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const attachTo = useRef<string | null>(null)
  const reload = () => setVersion((v) => v + 1)

  useEffect(() => {
    let alive = true
    fetch(`/api/users/${userId}/compliance`)
      .then(async (res) => {
        const body = await res.json().catch(() => null)
        if (!alive) return
        if (!res.ok) { setError(body?.error ?? "Could not load the checks"); return }
        setError(null)
        setData(body)
      })
      .catch(() => { if (alive) setError("Could not load the checks") })
    return () => { alive = false }
  }, [userId, version])

  async function call(url: string, init: RequestInit) {
    setBusy(true); setError(null)
    const res = await fetch(url, init)
    const out = await res.json().catch(() => null)
    setBusy(false)
    if (!res.ok) { setError(out?.error ?? "Something went wrong"); return false }
    reload()
    return true
  }

  function verify(item: ComplianceItemView) {
    void call(`/api/staff-compliance/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ verified: true }) })
  }
  function remove(item: ComplianceItemView) {
    if (!confirm(`Delete this ${STAFF_CHECK_LABELS[item.type].toLowerCase()}${item.files.length ? " and its files" : ""}? To renew, record a new check instead.`)) return
    void call(`/api/staff-compliance/${item.id}`, { method: "DELETE" })
  }
  function pickFile(item: ComplianceItemView) {
    attachTo.current = item.id
    fileInput.current?.click()
  }
  async function upload(file: File | undefined) {
    const id = attachTo.current
    if (!file || !id) return
    const fd = new FormData()
    fd.append("file", file)
    await call(`/api/staff-compliance/${id}/files`, { method: "POST", body: fd })
    if (fileInput.current) fileInput.current.value = ""
  }
  function removeFile(item: ComplianceItemView, fileId: string) {
    if (!confirm("Remove this file?")) return
    void call(`/api/staff-compliance/${item.id}/files/${fileId}`, { method: "DELETE" })
  }
  async function loadLog() {
    const res = await fetch(`/api/users/${userId}/compliance/access-log`)
    const out = await res.json().catch(() => null)
    if (!res.ok) { setError(out?.error ?? "Could not load the access log"); return }
    setLog(out)
  }

  return (
    <div style={{ padding: "20px 28px 40px", display: "grid", gap: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
        <div>
          <h2 style={{ fontFamily: "var(--kh-font-serif)", fontSize: 22, fontWeight: 400, margin: 0 }}>Staff checks</h2>
          <div style={{ fontSize: 12, color: "var(--kh-ink-400)", display: "flex", alignItems: "center", gap: 5, marginTop: 2 }}>
            <Lock size={11} /> Confidential — every view and change is logged.
          </div>
        </div>
        {data && <CheckStatusPill status={data.status}>{data.status === "ok" ? "All required checks in place" : undefined}</CheckStatusPill>}
        {canEdit && (
          <button type="button" className="kh-btn kh-btn--primary" style={{ marginLeft: "auto" }} onClick={() => setDraft(newDraft())}>
            <Plus size={13} /> Record a check
          </button>
        )}
      </div>

      {error && <div role="alert" style={{ background: "#FDEAEA", color: "#C0392B", borderRadius: 8, padding: "8px 12px", fontSize: 12.5 }}>{error}</div>}
      <input ref={fileInput} type="file" accept="application/pdf,image/*" hidden onChange={(e) => void upload(e.target.files?.[0])} />

      {!data ? (
        <div className="kh-card" style={{ padding: 24, color: "var(--kh-ink-400)", fontSize: 13 }}>Loading…</div>
      ) : (
        <>
          <div className="kh-card" style={{ overflow: "hidden" }}>
            <div className="kh-card-header"><span className="kh-card-title">Current status</span><span className="kh-card-meta">{data.role_name ?? "No role"}</span></div>
            <div className="kh-table-scroll">
              <table className="kh-table" style={{ fontSize: 12.5, minWidth: 560 }}>
                <thead><tr><th>Check</th><th>Status</th><th>Date</th><th>Due</th><th /></tr></thead>
                <tbody>
                  {data.lines.length === 0 && <tr><td colSpan={5} style={{ color: "var(--kh-ink-400)" }}>No checks required for this role, none recorded.</td></tr>}
                  {data.lines.map((l) => (
                    <tr key={l.type}>
                      <td>{STAFF_CHECK_LABELS[l.type]}{!l.required && <span style={{ color: "var(--kh-ink-400)" }}> · optional</span>}</td>
                      <td><CheckStatusPill status={l.status} /></td>
                      <td>{l.item ? formatDate(l.item.issued_on) : "—"}</td>
                      <td>{l.due ? formatDate(l.due) : "—"}</td>
                      <td style={{ textAlign: "right" }}>
                        {canEdit && (
                          <button type="button" className="kh-btn" style={{ padding: "3px 10px", fontSize: 12 }} onClick={() => setDraft(newDraft(l.type))}>
                            {l.item ? "Renew" : "Add"}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="kh-card" style={{ overflow: "hidden" }}>
            <div className="kh-card-header"><span className="kh-card-title">All records</span><span className="kh-card-meta">{data.items.length}</span></div>
            <div className="kh-table-scroll">
              <table className="kh-table" style={{ fontSize: 12.5, minWidth: 760 }}>
                <thead><tr><th>Check</th><th>Date</th><th>Due</th><th>Verified</th><th>Result / files</th><th /></tr></thead>
                <tbody>
                  {data.items.length === 0 && <tr><td colSpan={6} style={{ color: "var(--kh-ink-400)" }}>Nothing recorded yet.</td></tr>}
                  {data.items.map((it) => (
                    <tr key={it.id}>
                      <td>
                        <div style={{ fontWeight: 600, color: "var(--kh-ink-900)" }}>{STAFF_CHECK_LABELS[it.type]}</div>
                        {it.title !== STAFF_CHECK_LABELS[it.type] && <div style={{ fontSize: 11.5, color: "var(--kh-ink-500)" }}>{it.title}</div>}
                        {it.notes && <div style={{ fontSize: 11.5, color: "var(--kh-ink-400)" }}>{it.notes}</div>}
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>{formatDate(it.issued_on)}</td>
                      <td style={{ whiteSpace: "nowrap" }}>{it.expires_on ? formatDate(it.expires_on) : "—"} <CheckStatusPill status={it.status} /></td>
                      <td style={{ fontSize: 12 }}>
                        {it.verified_at ? (
                          <>{it.verified_by_name ?? "—"}<div style={{ color: "var(--kh-ink-400)", fontSize: 11 }}>{formatDate(it.verified_at)}</div></>
                        ) : canEdit ? (
                          <button type="button" className="kh-btn" style={{ padding: "2px 8px", fontSize: 11.5 }} disabled={busy} onClick={() => verify(it)}>Mark verified</button>
                        ) : "Not verified"}
                      </td>
                      <td style={{ fontSize: 12 }}>
                        {isCriminalRecordType(it.type) ? (
                          <span>{it.result ? CRIMINAL_RECORD_RESULT_LABELS[it.result] : "—"} <span style={{ color: "var(--kh-ink-400)" }}>· no copy kept</span></span>
                        ) : (
                          <div style={{ display: "grid", gap: 2 }}>
                            {it.files.map((f) => (
                              <span key={f.id} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                                {f.url ? <a href={f.url} target="_blank" rel="noreferrer" style={{ color: "var(--kh-peach-d)" }}>{f.name}</a> : f.name}
                                {canEdit && (
                                  <button type="button" aria-label={`Remove ${f.name}`} onClick={() => removeFile(it, f.id)}
                                    style={{ background: "none", border: "none", color: "var(--kh-ink-300)", cursor: "pointer", padding: 0 }}><Trash2 size={11} /></button>
                                )}
                              </span>
                            ))}
                            {canEdit && it.can_attach && (
                              <button type="button" onClick={() => pickFile(it)} disabled={busy}
                                style={{ background: "none", border: "none", color: "var(--kh-ink-500)", cursor: "pointer", padding: 0, fontSize: 11.5, display: "inline-flex", alignItems: "center", gap: 4 }}>
                                <Paperclip size={11} /> Attach certificate
                              </button>
                            )}
                            {!it.files.length && !canEdit && "—"}
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        {canEdit && <button type="button" className="kh-btn" style={{ padding: "3px 10px", fontSize: 12 }} onClick={() => setDraft(draftFrom(it))}>Edit</button>}
                        {canDelete && (
                          <button type="button" aria-label="Delete" className="kh-btn" style={{ padding: "3px 8px", marginLeft: 4 }} disabled={busy} onClick={() => remove(it)}><Trash2 size={12} /></button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {canDelete && (
            <div className="kh-card" style={{ padding: "12px 16px" }}>
              {log === null ? (
                <button type="button" className="kh-btn" onClick={() => void loadLog()}>Show access log</button>
              ) : (
                <>
                  <div className="kh-card-title" style={{ marginBottom: 8 }}>Access log</div>
                  {log.length === 0 ? <p style={{ fontSize: 12.5, color: "var(--kh-ink-400)", margin: 0 }}>No access recorded.</p> : (
                    <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, color: "var(--kh-ink-700)", display: "grid", gap: 3 }}>
                      {log.map((e) => (
                        <li key={e.id}>{formatDate(e.created_at)} {new Date(e.created_at).toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit" })} — {e.user_name ?? "Unknown"} · {e.action} · {e.context.replace(/_/g, " ")}</li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}

      {draft && data && (
        <CheckModal staffId={userId} staffName={data.name} draft={draft} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); reload() }} />
      )}
    </div>
  )
}
