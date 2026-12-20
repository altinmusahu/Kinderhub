"use client"

import { useConsentFields } from "@/components/consent/ConsentFields"
import type { Purpose } from "@/lib/consent"
import { useState } from "react"

export function ContractSignForm({ token, guardianName, purposes }: { token: string; guardianName: string; purposes: Purpose[] }) {
  const { fields, decisions, language } = useConsentFields(purposes)
  const [name, setName] = useState("")
  const [agree, setAgree] = useState(false)
  const [state, setState] = useState<"idle" | "sending" | "done" | "gone">("idle")
  const [allSigned, setAllSigned] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (name.trim().length < 2) return setError("Please type your full name.")
    if (!agree) return setError("Please tick the box to confirm you agree to the contract.")
    setState("sending"); setError(null)
    const res = await fetch("/api/parent-actions/contract-sign", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, signed_name: name.trim(), agree: true, language, decisions: decisions.length ? decisions : undefined }),
    }).catch(() => null)
    if (res?.ok) {
      const body = await res.json().catch(() => null)
      setAllSigned(!!body?.all_signed)
      return setState("done")
    }
    if (res?.status === 410) return setState("gone")
    setState("idle")
    setError((await res?.json().catch(() => null))?.error ?? "Something went wrong. Please try again.")
  }

  if (state === "done") {
    return (
      <div role="status" style={{ padding: "12px 14px", borderRadius: 10, background: "var(--kh-sage-bg)", color: "var(--kh-sage-d)", fontSize: 14 }}>
        Thank you, your signature has been recorded.{" "}
        {allSigned ? "All guardians have signed: your Kita will confirm the place." : "The contract is complete once every guardian has signed."}
      </div>
    )
  }
  if (state === "gone") {
    return <div role="status" style={{ padding: "12px 14px", borderRadius: 10, background: "var(--kh-ink-50)", color: "var(--kh-ink-700)", fontSize: 14 }}>This link is no longer valid. Please contact your Kita.</div>
  }
  return (
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 12, borderTop: "1px solid var(--kh-border)", paddingTop: 16 }}>
      {purposes.length > 0 && <fieldset className="min-w-0" disabled={state === "sending"}>
        <legend className="text-lg font-medium">Optional consents</legend>
        <p className="kh-sub my-2">These choices are separate from signing the contract. Leave any item unchanged to keep the previous decision.</p>
        {fields}
      </fieldset>}
      <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12.5, color: "var(--kh-ink-700)" }}>
        Type your full name to sign
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="name" placeholder={guardianName}
          style={{ padding: "10px 12px", border: "1px solid var(--kh-border)", borderRadius: 9, fontSize: 15, fontFamily: "inherit" }} />
      </label>
      <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, color: "var(--kh-ink-900)" }}>
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ marginTop: 3, width: 18, height: 18 }} />
        I have read the contract above and agree to it.
      </label>
      <p style={{ fontSize: 12, color: "var(--kh-ink-500)", margin: 0, lineHeight: 1.5 }}>
        This is a simple electronic signature: your typed name, the time, your IP address and browser are recorded with
        the contract. It is not a qualified electronic signature (QES) under the Swiss ZertES. If you prefer to sign on
        paper, please contact your Kita.
      </p>
      {error && <div role="alert" style={{ fontSize: 13, color: "#B42318" }}>{error}</div>}
      <button type="submit" className="kh-btn kh-btn--primary" disabled={state === "sending"} style={{ alignSelf: "flex-start", fontSize: 14, padding: "9px 18px" }}>
        {state === "sending" ? "Signing…" : "Sign contract"}
      </button>
    </form>
  )
}
