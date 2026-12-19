"use client"

import { useEffect, useState } from "react"
import { Ban, Check, X } from "lucide-react"
import type { KidAttendanceWithDetails } from "@/app/api/modules/kid_attendance/kid_attendance.types"
import { notifyAttendanceUpdated } from "@/lib/attendance-events"
import { Spinner } from "@/components/ui/Spinner"
import { formatDateWithWeekday, formatTime, initialsFromName } from "@/components/ui/helper"

type PickupOption = { type: "guardian" | "authorised_pickup"; id: string; name: string; relation: string | null; phone: string | null; photo_url: string | null; id_check_note: string | null }
type Restriction = { id: string; person_name: string; note: string | null }

const STATUS_TONE: Record<string, { bg: string; color: string; label: string }> = {
  in: { bg: "var(--kh-sage-bg)", color: "var(--kh-sage-d)", label: "Checked in" },
  late: { bg: "#FEF3E2", color: "#B07A1A", label: "Late" },
  out: { bg: "var(--kh-ink-50)", color: "var(--kh-ink-600)", label: "Checked out" },
  pending: { bg: "var(--kh-ink-50)", color: "var(--kh-ink-400)", label: "Not arrived" },
}

function CheckoutDetail({
  classId,
  kidId,
  kidName,
  onSaved,
  onToast,
}: {
  classId: string
  kidId: string
  kidName: string
  onSaved: (row: KidAttendanceWithDetails) => void
  onToast: (message: string) => void
}) {
  const [options, setOptions] = useState<PickupOption[] | null>(null)
  const [restrictions, setRestrictions] = useState<Restriction[]>([])
  const [picked, setPicked] = useState<string>("")
  const [note, setNote] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    fetch(`/api/classes/${classId}/attendance/pickup-options?kid_id=${kidId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { options: PickupOption[]; restrictions: Restriction[] }) => { setOptions(d.options ?? []); setRestrictions(d.restrictions ?? []) })
      .catch(() => { setOptions([]); setError("Couldn't load who may pick up this child.") })
  }, [classId, kidId])

  const today = new Date().toISOString().split("T")[0]
  const choice = options?.find((o) => `${o.type}:${o.id}` === picked) ?? null

  async function save() {
    if (!choice) { setError("Select who is picking the child up."); return }
    setSaving(true)
    setError("")
    try {
      const res = await fetch(`/api/classes/${classId}/attendance/${today}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kid_id: kidId, action: "check_out", picked_up_by: { type: choice.type, id: choice.id }, pickup_note: note.trim() || null }),
      })
      if (res.ok) {
        onSaved(await res.json())
        onToast(`${kidName} was picked up by ${choice.name}.`)
        notifyAttendanceUpdated(classId)
      } else {
        const j = await res.json().catch(() => ({}))
        setError(j.error ?? "Failed to save check-out. Please try again.")
      }
    } catch {
      setError("Network error. Please try again.")
    } finally {
      setSaving(false)
    }
  }

  const label = { fontSize: 10.5, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)", textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 6 } as const

  return (
    <div style={{ marginLeft: 37, marginTop: 8, padding: "10px 12px", background: "var(--kh-bg)", border: "1px solid var(--kh-ink-100)", borderRadius: 11, display: "flex", flexDirection: "column", gap: 10 }}>
      {restrictions.length > 0 && (
        <div role="alert" style={{ padding: "9px 11px", borderRadius: 9, background: "#FDE2E2", border: "1px solid #F5A3A3", color: "#B42318", fontSize: 12.5 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 700 }}><Ban size={13} /> Pickup restriction</div>
          {restrictions.map((r) => (
            <div key={r.id} style={{ marginTop: 3 }}>Do not release to <strong>{r.person_name}</strong>{r.note ? ` — ${r.note}` : ""}</div>
          ))}
        </div>
      )}
      <div>
        <div style={label}>Picked up by</div>
        {options === null ? (
          <Spinner size="sm" />
        ) : options.length === 0 ? (
          <div style={{ fontSize: 12.5, color: "#B42318" }}>
            Nobody is authorised to pick up {kidName}. Add an authorised pickup on the child&apos;s profile before checking out.
          </div>
        ) : (
          <div role="radiogroup" aria-label="Picked up by" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 8 }}>
            {options.map((o) => {
              const key = `${o.type}:${o.id}`
              const on = picked === key
              return (
                <button key={key} type="button" role="radio" aria-checked={on} onClick={() => setPicked(key)}
                  style={{ display: "flex", alignItems: "center", gap: 9, textAlign: "left", padding: "8px 10px", borderRadius: 10, cursor: "pointer",
                    border: `1.5px solid ${on ? "var(--kh-peach)" : "var(--kh-border)"}`, background: on ? "var(--kh-peach-bg)" : "var(--kh-surface)" }}>
                  {o.photo_url ? (
                    // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from a private bucket
                    <img src={o.photo_url} alt={`Photo of ${o.name}`} width={40} height={40} style={{ width: 40, height: 40, borderRadius: 9, objectFit: "cover", flexShrink: 0 }} />
                  ) : (
                    <span style={{ width: 40, height: 40, borderRadius: 9, background: "var(--kh-ink-50)", color: "var(--kh-ink-500)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, flexShrink: 0 }}>
                      {initialsFromName(o.name)}
                    </span>
                  )}
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: "block", fontSize: 12.5, fontWeight: 600, color: "var(--kh-ink-900)" }}>{o.name}</span>
                    <span style={{ display: "block", fontSize: 11, color: "var(--kh-ink-500)" }}>{[o.relation, o.phone].filter(Boolean).join(" · ")}</span>
                    {o.id_check_note && <span style={{ display: "block", fontSize: 11, color: "#B07A1A" }}>ID check: {o.id_check_note}</span>}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>
      <div>
        <div style={label}>Pickup note</div>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note…" maxLength={500} style={{ width: "100%", border: "1px solid var(--kh-border)", borderRadius: 9, padding: "7px 9px", fontSize: 12.5, background: "var(--kh-surface)", outline: "none", boxSizing: "border-box" }} />
      </div>
      {error && <span style={{ fontSize: 11.5, color: "#C0392B" }}>{error}</span>}
      <button onClick={save} disabled={saving || !choice} style={{ alignSelf: "flex-start", fontSize: 12, fontWeight: 600, padding: "6px 14px", border: "none", borderRadius: 8, background: choice ? "var(--kh-peach)" : "var(--kh-ink-200)", color: "#fff", cursor: saving || !choice ? "not-allowed" : "pointer", opacity: saving ? 0.6 : 1 }}>
        {saving ? "Saving…" : "Confirm check-out"}
      </button>
    </div>
  )
}

export default function TakeAttendanceModal({
  classId,
  className,
  readOnly = false,
  onClose,
}: {
  classId: string
  className: string
  readOnly?: boolean
  onClose: () => void
}) {
  const [rows, setRows] = useState<KidAttendanceWithDetails[] | null>(null)
  const [expandedKidId, setExpandedKidId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [pendingKidId, setPendingKidId] = useState<string | null>(null)
  const [markingAll, setMarkingAll] = useState(false)
  const today = new Date().toISOString().split("T")[0]

  useEffect(() => {
    fetch(`/api/classes/${classId}/attendance/${today}`)
      .then((r) => r.json())
      .then((d: KidAttendanceWithDetails[]) => setRows(Array.isArray(d) ? d : []))
  }, [classId, today])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3000)
    return () => clearTimeout(t)
  }, [toast])

  function updateRow(kidId: string, row: KidAttendanceWithDetails) {
    setRows((prev) => (prev ?? []).map((r) => (r.kid_id === kidId ? row : r)))
  }

  async function quickAction(kidId: string, kidName: string, action: "check_in" | "check_out") {
    // Check-out is only saved once someone is chosen from the authorised list.
    if (action === "check_out") { setExpandedKidId(kidId); return }
    setPendingKidId(kidId)
    try {
      const res = await fetch(`/api/classes/${classId}/attendance/${today}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kid_id: kidId, action }),
      })
      if (res.ok) {
        const row: KidAttendanceWithDetails = await res.json()
        setToast(`${kidName} was checked in.`)
        notifyAttendanceUpdated(classId)
        updateRow(kidId, row)
      }
    } finally {
      setPendingKidId(null)
    }
  }

  async function markAllPresent() {
    if (!rows) return
    const pending = rows.filter((r) => r.status === "pending")
    if (pending.length === 0) return
    setMarkingAll(true)
    try {
      const updated = await Promise.all(
        pending.map((r) =>
          fetch(`/api/classes/${classId}/attendance/${today}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ kid_id: r.kid_id, action: "check_in" }),
          }).then((res) => (res.ok ? res.json() : null))
        )
      )
      updated.forEach((row) => row && updateRow(row.kid_id, row))
      setToast(`Marked ${pending.length} ${pending.length === 1 ? "child" : "children"} present.`)
      notifyAttendanceUpdated(classId)
    } finally {
      setMarkingAll(false)
    }
  }

  const marked = rows?.filter((r) => r.status !== "pending").length ?? 0
  const total = rows?.length ?? 0
  const counts = {
    in: rows?.filter((r) => r.status === "in").length ?? 0,
    late: rows?.filter((r) => r.status === "late").length ?? 0,
    out: rows?.filter((r) => r.status === "out").length ?? 0,
    pending: rows?.filter((r) => r.status === "pending").length ?? 0,
  }

  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(42,32,24,0.45)", backdropFilter: "blur(2px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div style={{ width: 760, maxWidth: "100%", maxHeight: "92%", background: "var(--kh-surface)", borderRadius: 18, boxShadow: "0 24px 70px rgba(42,36,28,.35)", display: "flex", flexDirection: "column", overflow: "hidden" }}>

        {/* Header */}
        <div style={{ padding: "18px 22px 0", background: "linear-gradient(180deg, var(--kh-peach-bg), var(--kh-surface) 85%)", borderBottom: "1px solid var(--kh-ink-100)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 40, height: 40, borderRadius: 12, background: "linear-gradient(150deg, var(--kh-peach-l), var(--kh-peach))", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <Check size={19} color="#fff" />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontFamily: "var(--kh-font-serif)", fontSize: 21, color: "var(--kh-ink-900)" }}>{readOnly ? "Attendance" : "Take attendance"} — {className}</div>
              <div style={{ fontSize: 12, color: "var(--kh-ink-500)", marginTop: 1 }}>{formatDateWithWeekday(new Date())}</div>
            </div>
            <div style={{ fontFamily: "var(--kh-font-mono)", fontSize: 12, color: "var(--kh-ink-500)", padding: "6px 10px", background: "var(--kh-surface)", border: "1px solid var(--kh-ink-100)", borderRadius: 9, flexShrink: 0 }}>
              {marked} / {total} marked
            </div>
            <button onClick={onClose} style={{ background: "none", border: "none", color: "var(--kh-ink-400)", cursor: "pointer", display: "flex", flexShrink: 0 }}>
              <X size={17} />
            </button>
          </div>
          {!readOnly && (
            <div style={{ display: "flex", alignItems: "center", gap: 16, marginTop: 14, paddingBottom: 6 }}>
              <button onClick={markAllPresent} disabled={markingAll} style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5, padding: "5px 10px", border: "1px solid var(--kh-border)", borderRadius: 7, background: "var(--kh-bg)", color: "var(--kh-ink-600)", cursor: markingAll ? "not-allowed" : "pointer", opacity: markingAll ? 0.6 : 1 }}>
                {markingAll ? <Spinner size="sm" /> : <Check size={12} />} {markingAll ? "Marking…" : "Mark all present"}
              </button>
            </div>
          )}
        </div>

        {toast && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 22px", background: "var(--kh-sage-bg)", color: "var(--kh-sage-d)", fontSize: 12.5, fontWeight: 500, borderBottom: "1px solid var(--kh-ink-100)" }}>
            <Check size={13} /> {toast}
          </div>
        )}

        {/* Rows */}
        <div style={{ overflow: "auto", padding: "6px 22px 4px", flex: 1 }}>
          {rows === null ? (
            <div style={{ padding: "32px 0", textAlign: "center", fontSize: 13, color: "var(--kh-ink-400)" }}>Loading…</div>
          ) : rows.length === 0 ? (
            <div style={{ padding: "32px 0", textAlign: "center", fontSize: 13, color: "var(--kh-ink-400)" }}>No children in this class yet.</div>
          ) : (
            rows.map((r, i) => {
              const tone = STATUS_TONE[r.status ?? "pending"]
              const time = formatTime(r.status === "out" ? r.check_out : r.check_in, "")
              return (
                <div key={r.kid_id} style={{ borderTop: i === 0 ? "none" : "1px solid var(--kh-ink-50)", padding: "10px 0" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
                    <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 26, height: 26, borderRadius: 8, background: "var(--kh-peach-bg)", color: "var(--kh-peach-d)", fontSize: 10, fontWeight: 700, flexShrink: 0 }}>
                      {initialsFromName(r.kid_name ?? "?")}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: "var(--kh-ink-900)" }}>{r.kid_name}</div>
                      {r.status === "out" && r.check_out_to_name && (
                        <div style={{ fontSize: 11.5, color: "var(--kh-ink-500)" }}>Picked up by {r.check_out_to_name}</div>
                      )}
                    </div>
                    {time && <span style={{ fontFamily: "var(--kh-font-mono)", fontSize: 11.5, color: "var(--kh-ink-500)" }}>{time}</span>}
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, fontWeight: 500, color: tone.color, background: tone.bg, borderRadius: 999, padding: "2px 8px" }}>
                      <span style={{ width: 6, height: 6, borderRadius: "50%", background: tone.color }} /> {tone.label}
                    </span>
                    {!readOnly && (
                      <div style={{ display: "flex", gap: 5 }}>
                        {r.status === "pending" ? (
                          <>
                            <button onClick={() => quickAction(r.kid_id, r.kid_name ?? "Child", "check_in")} disabled={pendingKidId === r.kid_id} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11.5, padding: "4px 10px", border: "none", borderRadius: 7, background: "var(--kh-peach)", color: "#fff", cursor: pendingKidId === r.kid_id ? "not-allowed" : "pointer", opacity: pendingKidId === r.kid_id ? 0.6 : 1 }}>
                              {pendingKidId === r.kid_id && <Spinner size="sm" />} Check in
                            </button>
                          </>
                        ) : r.status === "in" || r.status === "late" ? (
                          <button onClick={() => quickAction(r.kid_id, r.kid_name ?? "Child", "check_out")} disabled={pendingKidId === r.kid_id} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11.5, padding: "4px 10px", border: "1px solid var(--kh-border)", borderRadius: 7, background: "var(--kh-bg)", color: "var(--kh-ink-600)", cursor: pendingKidId === r.kid_id ? "not-allowed" : "pointer", opacity: pendingKidId === r.kid_id ? 0.6 : 1 }}>
                            {pendingKidId === r.kid_id && <Spinner size="sm" />} Check out
                          </button>
                        ) : (
                          <button onClick={() => setExpandedKidId(expandedKidId === r.kid_id ? null : r.kid_id)} style={{ fontSize: 11.5, padding: "4px 10px", border: "1px solid var(--kh-border)", borderRadius: 7, background: "var(--kh-bg)", color: "var(--kh-ink-600)", cursor: "pointer" }}>Edit</button>
                        )}
                      </div>
                    )}
                  </div>

                  {!readOnly && expandedKidId === r.kid_id && r.status !== "pending" && (
                    <CheckoutDetail classId={classId} kidId={r.kid_id} kidName={r.kid_name ?? "Child"} onSaved={(row) => { updateRow(r.kid_id, row); setExpandedKidId(null) }} onToast={setToast} />
                  )}
                </div>
              )
            })
          )}
        </div>

        {/* Footer */}
        <div style={{ padding: "13px 22px", borderTop: "1px solid var(--kh-ink-100)", display: "flex", alignItems: "center", gap: 10, background: "var(--kh-bg)" }}>
          <span style={{ fontSize: 11.5, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)" }}>
            {counts.in} in · {counts.late} late · {counts.out} out · {counts.pending} pending
          </span>
          <div style={{ flex: 1 }} />
          <button onClick={onClose} style={{ padding: "7px 16px", borderRadius: 8, fontSize: 13, fontWeight: 500, border: "1px solid var(--kh-ink-200)", background: "var(--kh-surface)", color: "var(--kh-ink-700)", cursor: "pointer" }}>Close</button>
        </div>
      </div>
    </div>
  )
}
