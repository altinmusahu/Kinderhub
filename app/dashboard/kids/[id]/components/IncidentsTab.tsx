"use client"

import { useEffect, useState } from "react"
import type { IncidentView } from "@/app/api/modules/incidents/incidents.types"
import { Spinner } from "@/components/ui/Spinner"
import { IncidentCard } from "@/app/dashboard/incidents/components/IncidentCard"

/** Child profile → Incidents: read-only; reports are handled in the class's Incidents tab. */
export function KidIncidentsTab({ kidId }: { kidId: string }) {
  const [items, setItems] = useState<IncidentView[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetch(`/api/children/${kidId}/incidents`, { cache: "no-store" })
      .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => null) }))
      .then(({ ok, body }) => {
        if (!alive) return
        if (ok && Array.isArray(body)) setItems(body)
        else { setItems([]); setError(body?.error ?? "Could not load incidents.") }
      })
    return () => { alive = false }
  }, [kidId])

  if (!items) return <div style={{ display: "flex", justifyContent: "center", padding: 32 }}><Spinner size="md" /></div>
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 860 }}>
      {error && <div role="alert" style={{ fontSize: 12.5, color: "#B42318" }}>{error}</div>}
      {items.length === 0 && !error
        ? <div className="kh-card" style={{ padding: "28px 16px", textAlign: "center", fontSize: 13, color: "var(--kh-ink-400)" }}>No incidents recorded.</div>
        : items.map((i) => <IncidentCard key={i.id} incident={i} showKid={false} />)}
    </div>
  )
}
