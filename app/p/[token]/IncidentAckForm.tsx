"use client"

import { useState } from "react"

export function IncidentAckForm({ token }: { token: string }) {
  const [read, setRead] = useState(false)
  const [comment, setComment] = useState("")
  const [state, setState] = useState<"idle" | "sending" | "done" | "gone">("idle")
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!read) return setError("Please tick the box to confirm you have read the report.")
    setState("sending"); setError(null)
    const res = await fetch("/api/parent-actions/incident-ack", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, read: true, comment: comment.trim() || null }),
    }).catch(() => null)
    if (res?.ok) return setState("done")
    if (res?.status === 410) return setState("gone")
    setState("idle")
    setError((await res?.json().catch(() => null))?.error ?? "Something went wrong. Please try again.")
  }

  if (state === "done") {
    return <div role="status" style={{ padding: "12px 14px", borderRadius: 10, background: "var(--kh-sage-bg)", color: "var(--kh-sage-d)", fontSize: 14 }}>Thank you. Your Kita can see that you have read the report.</div>
  }
  if (state === "gone") {
    return <div role="status" style={{ padding: "12px 14px", borderRadius: 10, background: "var(--kh-ink-50)", color: "var(--kh-ink-700)", fontSize: 14 }}>This link is no longer valid. Please contact your Kita.</div>
  }
  return (
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 12, borderTop: "1px solid var(--kh-border)", paddingTop: 16 }}>
      <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, color: "var(--kh-ink-900)" }}>
        <input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} style={{ marginTop: 3, width: 18, height: 18 }} />
        I have read this report
      </label>
      <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12.5, color: "var(--kh-ink-700)" }}>
        Comment (optional)
        <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} maxLength={1000}
          style={{ padding: "9px 11px", border: "1px solid var(--kh-border)", borderRadius: 9, fontSize: 14, fontFamily: "inherit", resize: "vertical" }} />
      </label>
      {error && <div role="alert" style={{ fontSize: 13, color: "#B42318" }}>{error}</div>}
      <button type="submit" className="kh-btn kh-btn--primary" disabled={state === "sending"} style={{ alignSelf: "flex-start", fontSize: 14, padding: "9px 18px" }}>
        {state === "sending" ? "Sending…" : "Confirm"}
      </button>
    </form>
  )
}
