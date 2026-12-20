"use client"

import { useEffect, useState } from "react"
import { MBtn, MDateInput, MField, MGrid, MSelect } from "@/components/ui/Modal"
import { CONCERN_CATEGORIES, CONCERN_CATEGORY_LABELS, type ConcernCategory } from "@/lib/child-protection"
import type { ReportableChild, SubmitReceipt } from "@/app/api/modules/child_protection/child_protection.types"
import { formatDate, formatTime } from "@/components/ui/helper"
import { ErrorBanner, MTextarea, MTimeInput, Notice, api, errText, nowParts, toIso } from "../child-protection/components/cp-ui"

/**
 * Step 1 of the guided flow — the facts. Any staff member. Write-only: after sending, the form
 * shows a receipt; the record itself is visible only to the Owner and the child-protection leads.
 */
export function ReportConcernForm() {
  const [children, setChildren] = useState<ReportableChild[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [receipt, setReceipt] = useState<SubmitReceipt | null>(null)
  const start = nowParts()
  const [form, setForm] = useState({
    kid_id: "", date: start.date, time: start.time, category: "" as ConcernCategory | "",
    description: "", child_statements: "", actions_taken: "",
  })
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }))

  useEffect(() => {
    let alive = true
    api<ReportableChild[]>("/api/child-protection/children")
      .then((c) => { if (alive) setChildren(c) })
      .catch((e) => { if (alive) setError(errText(e)) })
    return () => { alive = false }
  }, [])

  async function submit() {
    const observed_at = toIso(form.date, form.time)
    if (!form.kid_id) return setError("Choose the child")
    if (!observed_at) return setError("Enter when you observed it")
    if (!form.category) return setError("Choose a category")
    if (!form.description.trim()) return setError("Describe what you saw or heard")
    setSaving(true)
    setError(null)
    try {
      const r = await api<SubmitReceipt>("/api/child-protection/concerns", "POST", {
        kid_id: form.kid_id, observed_at, category: form.category, description: form.description,
        child_statements: form.child_statements || null, actions_taken: form.actions_taken || null,
      })
      setReceipt(r)
    } catch (e) {
      setError(errText(e))
    } finally {
      setSaving(false)
    }
  }

  function another() {
    const n = nowParts()
    setForm({ kid_id: "", date: n.date, time: n.time, category: "", description: "", child_statements: "", actions_taken: "" })
    setReceipt(null)
  }

  if (receipt) {
    return (
      <div className="kh-card" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 12, maxWidth: 720 }}>
        <h2 style={{ margin: 0, fontFamily: "var(--kh-font-serif)", fontSize: 22, fontWeight: 400, color: "var(--kh-ink-900)" }}>Thank you — your report was sent</h2>
        <p style={{ margin: 0, fontSize: 13, color: "var(--kh-ink-600)", lineHeight: 1.6 }}>
          Sent on {formatDate(receipt.submitted_at)} at {formatTime(receipt.submitted_at)}. The child-protection lead has been notified
          and will take it from here. For confidentiality you can&apos;t open the report again; if you notice anything else, send a new one.
        </p>
        <Notice tone="info">Please don&apos;t discuss it with colleagues or the parents, and don&apos;t question the child further. Talk to the lead if you are worried.</Notice>
        <div><MBtn variant="secondary" onClick={another}>Report another concern</MBtn></div>
      </div>
    )
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 820 }}>
      <Notice>
        <strong>Is the child in immediate danger?</strong> Call the police (117) or an ambulance (144) first, then tell the lead.
      </Notice>
      <Notice tone="info">
        Write down <strong>facts</strong>: what you saw or heard, when and where. Quote the child&apos;s own words exactly.
        Don&apos;t interpret, don&apos;t question the child, don&apos;t confront the parents. Only the child-protection lead(s) and
        the Owner can read this report.
      </Notice>
      <ErrorBanner error={error} />
      <div className="kh-card" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 14 }}>
        <MGrid>
          <MField label="Child" required>
            <MSelect value={form.kid_id} onChange={(e) => set("kid_id", e.target.value)} disabled={!children}>
              <option value="">{children ? "Choose the child" : "Loading…"}</option>
              {(children ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}{c.class_name ? ` · ${c.class_name}` : ""}</option>)}
            </MSelect>
          </MField>
          <MField label="Category" required hint="Your best guess; the lead can see the full description.">
            <MSelect value={form.category} onChange={(e) => set("category", e.target.value as ConcernCategory)}>
              <option value="">Choose a category</option>
              {CONCERN_CATEGORIES.map((c) => <option key={c} value={c}>{CONCERN_CATEGORY_LABELS[c]}</option>)}
            </MSelect>
          </MField>
          <MField label="Date observed" required>
            <MDateInput value={form.date} onChange={(v) => set("date", v)} required />
          </MField>
          <MField label="Time" required>
            <MTimeInput value={form.time} onChange={(v) => set("time", v)} />
          </MField>
        </MGrid>
        <MField label="What did you see or hear?" required hint="Facts only: what, when, where, who was there.">
          <MTextarea rows={6} value={form.description} onChange={(e) => set("description", e.target.value)} maxLength={10000} />
        </MField>
        <MField label="The child's own words" optional hint="Exactly as said, in quotes. Don't ask leading questions.">
          <MTextarea rows={3} value={form.child_statements} onChange={(e) => set("child_statements", e.target.value)} maxLength={5000} />
        </MField>
        <MField label="What have you done so far?" optional hint="E.g. comforted the child, told the group lead, first aid.">
          <MTextarea rows={3} value={form.actions_taken} onChange={(e) => set("actions_taken", e.target.value)} maxLength={5000} />
        </MField>
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <MBtn variant="accent" onClick={submit} disabled={saving}>{saving ? "Sending…" : "Send to the lead"}</MBtn>
        </div>
      </div>
    </div>
  )
}
