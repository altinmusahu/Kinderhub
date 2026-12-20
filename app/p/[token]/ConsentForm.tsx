"use client"

import { useState } from "react"
import { useConsentFields } from "@/components/consent/ConsentFields"
import type { Purpose } from "@/lib/consent"
import { LinkUnavailable } from "./LinkUnavailable"

export function ConsentForm({ name, token, purposes }: { name: string; token: string; purposes: Purpose[] }) {
  const { fields, language, decisions } = useConsentFields(purposes)
  const [state, setState] = useState<"idle" | "sending" | "done" | "gone">("idle")
  const [error, setError] = useState("")
  if (state === "gone") return <LinkUnavailable />

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setState("sending")
    setError("")
    const res = await fetch("/api/parent-actions/consent", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, language, decisions }),
    }).catch(() => null)
    if (res?.ok) return setState("done")
    if (res?.status === 410) return setState("gone")
    setState("idle")
    setError((await res?.json().catch(() => null))?.error ?? "Could not save your choices. Please try again.")
  }

  return (
    <main className="min-h-screen bg-[var(--kh-bg)] px-4 py-8">
      <section className="kh-card mx-auto max-w-2xl p-5 sm:p-8">
        <h1 className="kh-h1">Consents for {name}</h1>
        {state === "done" ? <p className="mt-4" role="status">Your choices have been recorded. Contact your Kita for a new link to change them.</p> :
          <form onSubmit={save} className="mt-3 grid gap-4">
            <p className="kh-sub">You can grant, deny or withdraw each permission separately. Leave any other choices unchanged. This link works once.</p>
            <fieldset disabled={state === "sending"} className="min-w-0">{fields}</fieldset>
            {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
            <button className="kh-btn kh-btn--primary justify-self-start disabled:opacity-50" disabled={!decisions.length || state === "sending"}>
              {state === "sending" ? "Saving…" : "Save my choices"}
            </button>
          </form>}
      </section>
    </main>
  )
}
