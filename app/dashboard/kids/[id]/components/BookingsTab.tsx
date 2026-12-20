"use client"

import { useCallback, useEffect, useState } from "react"
import { AlertTriangle, CalendarDays, Plus } from "lucide-react"
import { MBtn, MDateInput, MField, MGrid, MInput, MSelect, MToggle, Modal } from "@/components/ui/Modal"
import { DaysEditor } from "@/app/components/dashboard/enrollment/DaysEditor"
import { BookingStatusPill } from "@/app/components/dashboard/enrollment/badges"
import { BOOKING_STATUSES, BOOKING_STATUS_LABELS, type BookingStatus, type KidBookingView } from "@/app/api/modules/kid_bookings/kid_bookings.types"
import { carePercentage, describeDays, fullDaysFor, DEFAULT_DAY_UNITS, type BookingDays, type DayUnits, type Weekday } from "@/lib/bookings"
import { formatDate } from "@/components/ui/helper"

export type BookingClassOption = { id: string; name: string; weekdays: Weekday[] }

type Draft = {
  id: string | null
  class_id: string
  valid_from: string
  valid_until: string
  days: BookingDays
  status: BookingStatus
}

const todayIso = () => new Date().toISOString().slice(0, 10)

async function errorOf(res: Response, fallback: string) {
  const b = await res.json().catch(() => null)
  return { message: (b && typeof b.error === "string" && b.error) || fallback, code: b?.code as string | undefined }
}

/**
 * A child's weekday places. Capacity is checked per weekday when a booking is active; a new
 * active booking ends the previous one the day before it starts. Bookings created by the
 * migration are flagged so the Kita checks the days.
 */
export function BookingsTab({ kidId, canEdit, classes }: { kidId: string; canEdit: boolean; classes: BookingClassOption[] }) {
  const [bookings, setBookings] = useState<KidBookingView[] | null>(null)
  const [units, setUnits] = useState<DayUnits>(DEFAULT_DAY_UNITS)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Bumped to reload the list after a change.
  const [version, setVersion] = useState(0)
  const load = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    let alive = true
    fetch(`/api/children/${kidId}/bookings`)
      .then(async (res) => {
        if (!alive) return
        if (!res.ok) { setError((await errorOf(res, "Could not load bookings")).message); setBookings([]); return }
        const body = await res.json()
        if (!alive) return
        setBookings(body.bookings)
        setUnits(body.day_units)
      })
      .catch(() => { if (alive) { setError("Could not load bookings"); setBookings([]) } })
    return () => { alive = false }
  }, [kidId, version])

  async function removePlanned(b: KidBookingView) {
    if (!window.confirm("Delete this planned booking?")) return
    const res = await fetch(`/api/children/${kidId}/bookings/${b.id}`, { method: "DELETE" })
    if (!res.ok) { setError((await errorOf(res, "Could not delete")).message); return }
    load()
  }

  function edit(b: KidBookingView) {
    setDraft({ id: b.id, class_id: b.class_id, valid_from: b.valid_from, valid_until: b.valid_until ?? "", days: b.days, status: b.status })
  }

  function endBooking(b: KidBookingView) {
    setDraft({ id: b.id, class_id: b.class_id, valid_from: b.valid_from, valid_until: b.valid_until ?? todayIso(), days: b.days, status: "ended" })
  }

  function startNew() {
    const cls = classes[0]
    setDraft({
      id: null, class_id: cls?.id ?? "", valid_from: todayIso(), valid_until: "",
      days: fullDaysFor(cls ? Object.fromEntries(cls.weekdays.map((d) => [d, {}])) : null), status: "active",
    })
  }

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <h2 className="kh-h2" style={{ margin: 0, fontFamily: "var(--kh-font-serif)", fontSize: 22, fontWeight: 400 }}>Weekday places</h2>
        {canEdit && classes.length > 0 && (
          <button type="button" className="kh-btn kh-btn--primary" style={{ marginLeft: "auto" }} onClick={startNew}><Plus size={13} /> New booking</button>
        )}
      </div>
      {error && <p role="alert" style={{ color: "#C0392B", fontSize: 12.5, margin: 0 }}>{error}</p>}

      {bookings === null ? (
        <p style={{ fontSize: 12.5, color: "var(--kh-ink-400)" }}>Loading…</p>
      ) : bookings.length === 0 ? (
        <div className="kh-card" style={{ padding: "28px 16px", textAlign: "center", fontSize: 13, color: "var(--kh-ink-400)" }}>No bookings yet.</div>
      ) : (
        bookings.map((b) => (
          <div key={b.id} className="kh-card" style={{ padding: 14, display: "grid", gap: 8 }}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              <CalendarDays size={14} style={{ color: "var(--kh-ink-400)" }} />
              <span style={{ fontWeight: 600, fontSize: 13.5 }}>{b.class_name ?? "Class"}</span>
              <BookingStatusPill status={b.status} />
              {b.migrated && (
                <span title="Created automatically from the old class assignment: all opening days as full days." style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, color: "#B07A1A", background: "#FEF3E2", borderRadius: 999, padding: "2px 8px" }}>
                  <AlertTriangle size={11} /> Migrated: please check the days
                </span>
              )}
              <span style={{ fontSize: 12, color: "var(--kh-ink-500)" }}>
                {formatDate(b.valid_from)} – {b.valid_until ? formatDate(b.valid_until) : "open-ended"}
              </span>
            </div>
            <div style={{ fontSize: 12.5, color: "var(--kh-ink-700)", fontFamily: "var(--kh-font-mono)" }}>
              {describeDays(b.days, "long") || "No days"} · {b.care_percentage}% care
            </div>
            {canEdit && b.status !== "ended" && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button type="button" className="kh-btn" onClick={() => edit(b)}>Edit</button>
                {b.status === "active" && <button type="button" className="kh-btn" onClick={() => endBooking(b)}>End</button>}
                {b.status === "planned" && <button type="button" className="kh-btn" onClick={() => removePlanned(b)}>Delete</button>}
              </div>
            )}
          </div>
        ))
      )}

      {draft && (
        <BookingModal
          kidId={kidId}
          draft={draft}
          classes={classes}
          units={units}
          onClose={() => setDraft(null)}
          onSaved={() => { setDraft(null); setError(null); load() }}
        />
      )}
    </div>
  )
}

function BookingModal({ kidId, draft: initial, classes, units, onClose, onSaved }: {
  kidId: string; draft: Draft; classes: BookingClassOption[]; units: DayUnits; onClose: () => void; onSaved: () => void
}) {
  const [d, setD] = useState(initial)
  const [override, setOverride] = useState({ needed: false, on: false, reason: "" })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const cls = classes.find((c) => c.id === d.class_id)
  const ending = d.status === "ended"

  async function save() {
    setSaving(true); setError(null)
    const res = await fetch(d.id ? `/api/children/${kidId}/bookings/${d.id}` : `/api/children/${kidId}/bookings`, {
      method: d.id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        class_id: d.class_id, valid_from: d.valid_from, valid_until: d.valid_until || null, days: d.days, status: d.status,
        override_age_range: override.on, override_reason: override.on ? override.reason : undefined,
      }),
    })
    setSaving(false)
    if (res.ok) { onSaved(); return }
    const e = await errorOf(res, "Could not save the booking")
    if (e.code === "AGE_OUT_OF_RANGE") setOverride((o) => ({ ...o, needed: true }))
    setError(e.message)
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={ending ? "End booking" : d.id ? "Edit booking" : "New booking"}
      sub={ending ? "The place is free again from the day after the end date" : "Capacity is checked per weekday"}
      icon={<CalendarDays size={16} />}
      width={640}
      footer={
        <>
          <MBtn variant="ghost" onClick={onClose}>Cancel</MBtn>
          <MBtn onClick={save} disabled={saving || !d.class_id}>{saving ? "Saving…" : ending ? "End booking" : "Save"}</MBtn>
        </>
      }
    >
      <div style={{ padding: "18px 22px", display: "grid", gap: 14 }}>
        <MGrid>
          <MField label="Class" required>
            <MSelect value={d.class_id} disabled={ending} onChange={(e) => setD((x) => ({ ...x, class_id: e.target.value }))}>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </MSelect>
          </MField>
          <MField label="Status">
            <MSelect value={d.status} onChange={(e) => setD((x) => ({ ...x, status: e.target.value as BookingStatus }))}>
              {BOOKING_STATUSES.map((s) => <option key={s} value={s}>{BOOKING_STATUS_LABELS[s]}</option>)}
            </MSelect>
          </MField>
          <MField label="From" required>
            <MDateInput value={d.valid_from} disabled={ending} onChange={(v) => setD((x) => ({ ...x, valid_from: v }))} />
          </MField>
          <MField label="Until" optional={!ending} required={ending} hint={ending ? "Last day of care" : "Empty = open-ended"}>
            <MDateInput value={d.valid_until} onChange={(v) => setD((x) => ({ ...x, valid_until: v }))} />
          </MField>
          {!ending && (
            <MField label={`Days · ${carePercentage(d.days, units)}% care`} colSpan={2}>
              <DaysEditor value={d.days} weekdays={cls?.weekdays} onChange={(days) => setD((x) => ({ ...x, days }))} />
            </MField>
          )}
        </MGrid>
        {override.needed && (
          <div style={{ display: "grid", gap: 8 }}>
            <MToggle on={override.on} title="Override the class age range" desc="Recorded with your reason" onChange={(v) => setOverride((o) => ({ ...o, on: v }))} />
            {override.on && (
              <MField label="Reason" required>
                <MInput value={override.reason} onChange={(e) => setOverride((o) => ({ ...o, reason: e.target.value }))} />
              </MField>
            )}
          </div>
        )}
        {error && <p role="alert" style={{ color: "#C0392B", fontSize: 12.5, margin: 0 }}>{error}</p>}
      </div>
    </Modal>
  )
}
