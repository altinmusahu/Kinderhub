"use client"

import { useEffect, useState } from "react"
import { Spinner } from "@/components/ui/Spinner"
import { timeAgo } from "@/components/ui/helper"
import type { Activities } from "@/app/api/modules/activities/activities.types"
import { send } from "./api"

export function ActivityList({ kidId }: { kidId: string }) {
  const [rows, setRows] = useState<Activities[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    send<Activities[]>(`/api/children/${kidId}/activity`).then((r) => (r.ok ? setRows(r.data ?? []) : setError(r.error)))
  }, [kidId])

  return (
    <div className="kh-card" style={{ padding: "16px 18px" }}>
      <div style={{ marginBottom: 12 }}>
        <span className="kh-card-title">Activity</span>
        <p style={{ fontSize: 12, color: "var(--kh-ink-400)", margin: "4px 0 0" }}>Changes to this child&apos;s profile, health record, pickups, diet and documents</p>
      </div>
      {error ? <p style={{ margin: 0, fontSize: 13, color: "var(--kh-ink-500)" }}>{error}</p>
        : !rows ? <Spinner size="sm" />
        : rows.length === 0 ? <p style={{ margin: 0, fontSize: 13, color: "var(--kh-ink-400)" }}>No activity yet.</p>
        : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {rows.map((a) => (
              <div key={a.id} style={{ display: "flex", gap: 10, padding: "10px 12px", borderRadius: 11, border: "1px solid var(--kh-border)", background: "var(--kh-ink-50)", fontSize: 12.5 }}>
                <span style={{ flex: 1 }}>{a.activity}</span>
                <span style={{ fontSize: 11.5, color: "var(--kh-ink-400)", whiteSpace: "nowrap" }}>{timeAgo(a.created_at)}</span>
              </div>
            ))}
          </div>
        )}
    </div>
  )
}
