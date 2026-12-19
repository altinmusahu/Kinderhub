"use client"

import { useState, useEffect, useMemo } from "react"
import { X, Search, Check } from "lucide-react"
import { Spinner } from "@/components/ui/Spinner"
import { formatAge, formatDate } from "@/components/ui/helper"
import { ageFit, ageInMonthsAt, enrollmentReferenceDate, formatAgeRange, isOutOfRange, type AgeFit } from "@/lib/age-range"

type Kid = { id: string; firstname: string; lastname: string; date_of_birth: string | null }

export type AddChildClassInfo = {
  name: string
  capacity: number
  enrolled: number
  min_age_months: number | null
  max_age_months: number | null
  starts_at: string | null
}

type Props = {
  classId: string
  cls: AddChildClassInfo
  canOverrideAge: boolean
  onClose: () => void
  onSuccess: () => void
}

type Failure = { kid: Kid; code?: string; message: string }

const fullName = (k: Kid) => `${k.firstname} ${k.lastname}`

export default function AddChildModal({ classId, cls, canOverrideAge, onClose, onSuccess }: Props) {
  const [kids, setKids] = useState<Kid[]>([])
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [override, setOverride] = useState(false)
  const [reason, setReason] = useState("")
  const [failures, setFailures] = useState<Failure[]>([])
  const [enrolledNow, setEnrolledNow] = useState(0)

  useEffect(() => {
    fetch("/api/kids")
      .then((r) => r.json())
      .then((data: Kid[]) => setKids(Array.isArray(data) ? data : []))
      .catch(() => setError("Failed to load children."))
      .finally(() => setLoading(false))
  }, [])

  const refDate = enrollmentReferenceDate(cls.starts_at)
  const fitOf = (k: Kid): AgeFit => ageFit(k.date_of_birth ? ageInMonthsAt(k.date_of_birth, refDate) : null, cls)
  const needsOverride = (k: Kid) => { const f = fitOf(k); return isOutOfRange(f) || f === "unknown_age" }

  const filtered = useMemo(() => {
    const q = query.toLowerCase()
    return q ? kids.filter((k) => fullName(k).toLowerCase().includes(q)) : kids
  }, [query, kids])

  const selectedKids = kids.filter((k) => selected.has(k.id))
  const outOfRange = selectedKids.filter(needsOverride)
  const spotsLeft = Math.max(0, cls.capacity - cls.enrolled - enrolledNow)
  const overCapacity = selectedKids.length > spotsLeft
  const overrideReady = outOfRange.length === 0 || (canOverrideAge && override && reason.trim().length >= 5)
  const canAssign = selectedKids.length > 0 && !overCapacity && overrideReady && !saving

  function toggleKid(id: string) {
    setFailures([])
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // One request at a time: the server checks capacity per request, so parallel requests could
  // all take the last spot.
  async function handleAssign() {
    if (!canAssign) return
    setSaving(true)
    setError(null)
    const failed: Failure[] = []
    let done = 0
    for (const kid of selectedKids) {
      const body = needsOverride(kid) ? { override_age_range: true, override_reason: reason.trim() } : {}
      const res = await fetch(`/api/kids/${classId}/kids/${kid.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }).catch(() => null)
      if (res?.ok) { done++; continue }
      const j = res ? await res.json().catch(() => ({})) : {}
      failed.push({ kid, code: j.code, message: j.error ?? "Assignment failed." })
    }
    setSaving(false)
    setEnrolledNow(n => n + done)
    if (done > 0) onSuccess()
    if (failed.length === 0) { onClose(); return }
    setKids(prev => prev.filter(k => !selectedKids.some(s => s.id === k.id) || failed.some(f => f.kid.id === k.id)))
    setSelected(new Set(failed.map(f => f.kid.id)))
    setFailures(failed)
  }

  async function handleWaitlist() {
    if (selectedKids.length === 0) return
    setSaving(true)
    setError(null)
    const failed: Kid[] = []
    for (const kid of selectedKids) {
      const res = await fetch(`/api/waitlist/${classId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kid_id: kid.id }),
      }).catch(() => null)
      if (!res?.ok) failed.push(kid)
    }
    setSaving(false)
    onSuccess()
    if (failed.length === 0) { onClose(); return }
    setError(`Couldn't add ${failed.map(fullName).join(", ")} to the waitlist.`)
  }

  const fullFailures = failures.filter(f => f.code === "CLASS_FULL")
  const btnBase: React.CSSProperties = { padding: "8px 16px", borderRadius: 8, fontSize: 13, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 6 }

  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(42,32,24,0.45)", backdropFilter: "blur(2px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div style={{ background: "var(--kh-surface)", borderRadius: 18, width: "100%", maxWidth: 460, maxHeight: "90dvh", boxShadow: "0 24px 60px rgba(0,0,0,0.18)", display: "flex", flexDirection: "column", overflow: "hidden" }}>

        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "18px 20px 14px", borderBottom: "1px solid var(--kh-ink-100)", flexShrink: 0 }}>
          <div>
            <div style={{ fontFamily: "var(--kh-font-serif)", fontSize: 20, color: "var(--kh-ink-900)", fontWeight: 400 }}>Add children to class</div>
            <div style={{ fontSize: 11.5, color: "var(--kh-ink-400)", marginTop: 2 }}>
              Age range {formatAgeRange(cls, "not set")} · {spotsLeft} spot{spotsLeft !== 1 ? "s" : ""} left · ages checked on {formatDate(refDate)}
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ width: 30, height: 30, borderRadius: 8, border: "1px solid var(--kh-ink-100)", background: "var(--kh-bg)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--kh-ink-500)", flexShrink: 0 }}>
            <X size={14} />
          </button>
        </div>

        {/* Search */}
        <div style={{ padding: "14px 20px 10px", flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid var(--kh-ink-200)", borderRadius: 10, padding: "8px 12px", background: "var(--kh-bg)" }}>
            <Search size={13} style={{ color: "var(--kh-ink-400)", flexShrink: 0 }} />
            <input
              autoFocus
              type="text"
              placeholder="Search by name…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ border: "none", outline: "none", background: "transparent", fontSize: 13, color: "var(--kh-ink-800)", width: "100%" }}
            />
          </div>
        </div>

        {/* Selected count badge */}
        {selected.size > 0 && (
          <div style={{ margin: "0 20px 6px", padding: "6px 12px", background: "var(--kh-peach-bg)", borderRadius: 8, fontSize: 12, color: "var(--kh-peach-d)", fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
            <span>{selected.size} {selected.size === 1 ? "child" : "children"} selected</span>
            <button onClick={() => { setSelected(new Set()); setFailures([]) }} style={{ background: "none", border: "none", fontSize: 11, color: "var(--kh-peach-d)", cursor: "pointer", fontWeight: 600, padding: 0 }}>Clear all</button>
          </div>
        )}

        {/* List */}
        <div style={{ flex: 1, overflowY: "auto", minHeight: 120, maxHeight: 280, padding: "0 20px 8px" }}>
          {loading ? (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: "32px 0", gap: 8, color: "var(--kh-ink-400)" }}>
              <Spinner size="md" />
              <span style={{ fontSize: 13 }}>Loading children…</span>
            </div>
          ) : filtered.length === 0 ? (
            <div style={{ textAlign: "center", padding: "32px 0", fontSize: 13, color: "var(--kh-ink-400)" }}>
              {query ? "No children match your search." : "All children are already assigned to a class."}
            </div>
          ) : (
            filtered.map((kid) => {
              const isSelected = selected.has(kid.id)
              const fit = fitOf(kid)
              const flagged = isOutOfRange(fit) || fit === "unknown_age"
              return (
                <button
                  key={kid.id}
                  onClick={() => toggleKid(kid.id)}
                  style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 10, border: "none", cursor: "pointer", background: isSelected ? "var(--kh-peach-bg)" : "transparent", outline: isSelected ? "2px solid var(--kh-peach)" : "none", outlineOffset: -1, marginBottom: 3, textAlign: "left", transition: "background 0.1s" }}
                >
                  <div style={{ width: 18, height: 18, borderRadius: 5, flexShrink: 0, border: `2px solid ${isSelected ? "var(--kh-peach)" : "var(--kh-ink-300)"}`, background: isSelected ? "var(--kh-peach)" : "transparent", display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.1s" }}>
                    {isSelected && <Check size={11} color="#fff" strokeWidth={3} />}
                  </div>
                  <div style={{ width: 32, height: 32, borderRadius: 9, flexShrink: 0, background: isSelected ? "var(--kh-peach)" : "var(--kh-peach-bg)", color: isSelected ? "#fff" : "var(--kh-peach-d)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "var(--kh-font-mono)", fontSize: 12, fontWeight: 700 }}>
                    {kid.firstname[0]}{kid.lastname[0]}
                  </div>
                  <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
                    <span style={{ fontSize: 13, fontWeight: 500, color: "var(--kh-ink-800)" }}>{fullName(kid)}</span>
                    <span style={{ fontSize: 11, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)" }}>{formatAge(kid.date_of_birth)}</span>
                  </span>
                  {flagged && (
                    <span style={{ fontSize: 10.5, fontWeight: 600, padding: "2px 8px", borderRadius: 99, background: "#FDF6E3", color: "#B07A1A", whiteSpace: "nowrap", flexShrink: 0 }}>
                      {fit === "too_young" ? "Too young" : fit === "too_old" ? "Too old" : "No DOB"}
                    </span>
                  )}
                </button>
              )
            })
          )}
        </div>

        <div style={{ overflowY: "auto", flexShrink: 0, maxHeight: "40dvh" }}>
          {/* Capacity */}
          {overCapacity && selectedKids.length > 0 && (
            <div role="status" style={{ margin: "0 20px 8px", padding: "8px 12px", background: "#FDF6E3", border: "1px solid #F7CC7A", borderRadius: 8, fontSize: 12, color: "#8A6200" }}>
              {spotsLeft === 0
                ? `${cls.name} is full.`
                : `Only ${spotsLeft} spot${spotsLeft !== 1 ? "s" : ""} left — select ${spotsLeft} or fewer to enroll.`}
              {" "}You can add the selected children to the waitlist instead.
            </div>
          )}

          {/* Age range */}
          {!overCapacity && outOfRange.length > 0 && (
            <div style={{ margin: "0 20px 8px", padding: "9px 12px", background: "#FDF6E3", border: "1px solid #F7CC7A", borderRadius: 8, fontSize: 12, color: "#8A6200", display: "flex", flexDirection: "column", gap: 7 }}>
              <span>
                ⚠ Outside the age range ({formatAgeRange(cls)}) on {formatDate(refDate)}: {outOfRange.map(fullName).join(", ")}.
              </span>
              {canOverrideAge ? (
                <>
                  <label style={{ display: "flex", alignItems: "center", gap: 7, fontWeight: 500, cursor: "pointer" }}>
                    <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} />
                    Override age range
                  </label>
                  {override && (
                    <input
                      type="text"
                      value={reason}
                      maxLength={500}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Reason (required, stored for audit)"
                      style={{ border: "1px solid var(--kh-ink-200)", borderRadius: 8, padding: "7px 10px", fontSize: 12.5, background: "var(--kh-bg)", color: "var(--kh-ink-800)", outline: "none" }}
                    />
                  )}
                </>
              ) : (
                <span>Deselect them — overriding the age range needs edit access to this class.</span>
              )}
            </div>
          )}

          {/* Server-side failures */}
          {failures.length > 0 && (
            <div role="alert" style={{ margin: "0 20px 8px", padding: "8px 12px", background: "var(--kh-pink-bg)", borderRadius: 8, fontSize: 12, color: "var(--kh-pink-d)", display: "flex", flexDirection: "column", gap: 4 }}>
              {failures.map(f => <span key={f.kid.id}>{fullName(f.kid)}: {f.message}</span>)}
            </div>
          )}

          {error && (
            <div style={{ margin: "0 20px 8px", padding: "8px 12px", background: "var(--kh-pink-bg)", borderRadius: 8, fontSize: 12, color: "var(--kh-pink-d)" }}>
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div style={{ padding: "14px 20px", borderTop: "1px solid var(--kh-ink-100)", display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap", flexShrink: 0 }}>
          <button onClick={onClose} style={{ ...btnBase, fontWeight: 500, border: "1px solid var(--kh-ink-200)", background: "var(--kh-bg)", color: "var(--kh-ink-700)", cursor: "pointer" }}>
            Cancel
          </button>
          {(overCapacity || fullFailures.length > 0) && selectedKids.length > 0 ? (
            <button
              onClick={handleWaitlist}
              disabled={saving}
              style={{ ...btnBase, border: "1px solid #F7CC7A", background: "#FDF6E3", color: "#8A6200", cursor: saving ? "not-allowed" : "pointer" }}
            >
              {saving && <Spinner size="sm" />}
              Add to waitlist instead
            </button>
          ) : (
            <button
              onClick={handleAssign}
              disabled={!canAssign}
              style={{ ...btnBase, padding: "8px 18px", border: "none", cursor: canAssign ? "pointer" : "not-allowed", background: canAssign ? "var(--kh-peach)" : "var(--kh-ink-200)", color: canAssign ? "#fff" : "var(--kh-ink-400)", transition: "background 0.15s" }}
            >
              {saving && <Spinner size="sm" />}
              {saving ? "Assigning…" : selected.size > 0 ? `Assign ${selected.size} ${selected.size === 1 ? "child" : "children"}` : "Assign to class"}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
