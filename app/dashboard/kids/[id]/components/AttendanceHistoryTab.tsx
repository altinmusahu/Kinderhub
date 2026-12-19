"use client"

import { useEffect, useState } from "react"
import { Spinner } from "@/components/ui/Spinner"
import { formatDate, formatTime } from "@/components/ui/helper"
import type { KidAttendanceWithDetails } from "@/app/api/modules/kid_attendance/kid_attendance.types"
import { send } from "./api"

const STATUS: Record<string, { label: string; color: string }> = {
  in: { label: "Present", color: "var(--kh-sage-d)" },
  late: { label: "Late", color: "#B07A1A" },
  out: { label: "Picked up", color: "var(--kh-ink-600)" },
  absent: { label: "Absent", color: "#B42318" },
  pending: { label: "—", color: "var(--kh-ink-400)" },
}
const th = { textAlign: "left", padding: "8px 10px", fontSize: 10.5, color: "var(--kh-ink-500)", textTransform: "uppercase", letterSpacing: ".05em", borderBottom: "1px solid var(--kh-ink-100)" } as const
const td = { padding: "8px 10px", borderBottom: "1px solid var(--kh-ink-50)", fontSize: 12.5 } as const

export function AttendanceHistoryTab({ kidId }: { kidId: string }) {
  const [rows, setRows] = useState<KidAttendanceWithDetails[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    send<KidAttendanceWithDetails[]>(`/api/children/${kidId}/attendance`).then((r) => (r.ok ? setRows(r.data ?? []) : setError(r.error)))
  }, [kidId])

  if (error) return <div className="kh-card" style={{ padding: 18, fontSize: 13, color: "var(--kh-ink-500)" }}>{error}</div>
  if (!rows) return <div style={{ padding: 32, display: "flex", justifyContent: "center" }}><Spinner /></div>
  return (
    <div className="kh-card" style={{ overflow: "hidden" }}>
      <div style={{ padding: "14px 18px 6px" }}><span className="kh-card-title">Recent attendance</span></div>
      {rows.length === 0 ? <p style={{ padding: "0 18px 16px", margin: 0, fontSize: 13, color: "var(--kh-ink-400)" }}>No attendance recorded yet.</p> : (
        <div className="kh-table-scroll">
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 560 }}>
            <thead><tr>{["Date", "Status", "In", "Out", "Picked up by"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => {
                const s = STATUS[r.status ?? "pending"] ?? STATUS.pending
                return (
                  <tr key={r.id}>
                    <td style={{ ...td, fontFamily: "var(--kh-font-mono)", fontSize: 11.5 }}>{formatDate(r.date)}</td>
                    <td style={{ ...td, color: s.color, fontWeight: 500 }}>{s.label}{r.status === "absent" && r.absent_reason ? ` · ${r.absent_reason}` : ""}</td>
                    <td style={td}>{formatTime(r.check_in, "—")}</td>
                    <td style={td}>{formatTime(r.check_out, "—")}</td>
                    <td style={td}>{r.check_out_to_name ?? r.back_up_check_out_to ?? "—"}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
