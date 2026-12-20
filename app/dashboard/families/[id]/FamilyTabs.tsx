"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { matchTab } from "@/lib/tabs"
import type { FamilyDetail, FamilyParent, FamilyKid } from "@/app/api/modules/families/families.types"
import type { ClassTransferEvent } from "@/app/api/modules/waitlist/waitlist.types"
import type { Activities } from "@/app/api/modules/activities/activities.types"
import AddParentButton from "./AddParentButton"
import EditParentButton from "./EditParentButton"
import { KhTooltip } from "@/components/ui/KhTooltip"
import { DocumentsTab } from "../../staff/[id]/components/DocumentsTab"
import AddKidButton from "./AddKidButton"
import { FamilyBillingTab } from "./FamilyBillingTab"
import { ageYears, formatDate, formatMoney, formatMonthYear, timeAgo } from "@/components/ui/helper"

const BILLING_FIELD_TOOLTIPS: Record<string, string> = {
  "Plan": "The child's attendance schedule, e.g. Full-time or Part-time on specific days — not a billing tier.",
  "Balance due": "The amount this family currently owes.",
  "Status": "Active families are currently enrolled, Waitlist families are waiting for a spot, Prospect families have enquired and have no signed contract yet, and Paused families have temporarily stopped attending.",
}

const TABS = ["Overview", "Parents", "Billing", "Documents", "Activity"] as const
type Tab = typeof TABS[number]

function ChildrenCard({ kids, familyId, canEdit }: { kids: FamilyKid[]; familyId: string; canEdit: boolean }) {
  return (
    <div className="kh-card" style={{ padding: "18px 20px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
        <span className="kh-card-title">Children</span>
        <span style={{ fontSize: 11.5, color: "var(--kh-ink-400)" }}>{kids.length} enrolled</span>
        {canEdit && <AddKidButton familyId={familyId} class_id={null} />}
      </div>
      {kids.length === 0 ? (
        <p style={{ fontSize: 13, color: "var(--kh-ink-400)", margin: 0 }}>No children added yet.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {kids.map((k) => (
            <Link key={k.id} href={`/dashboard/kids/${k.id}`} aria-label={`Open ${k.firstname} ${k.lastname}'s profile`} style={{
              display: "flex", alignItems: "center", gap: 12,
              padding: "11px 14px", borderRadius: 12,
              border: "1px solid var(--kh-border)", background: "var(--kh-ink-50)",
              textDecoration: "none", color: "inherit",
            }}>
              <div style={{
                width: 38, height: 38, borderRadius: 10, flexShrink: 0,
                background: k.gender === "Girl" ? "#FBCFE8" : k.gender === "Boy" ? "#BFDBFE" : "#D1FAE5",
                display: "flex", alignItems: "center", justifyContent: "center",
                fontSize: 16,
              }}>
                {k.gender === "Girl" ? "👧" : k.gender === "Boy" ? "👦" : "🧒"}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 13, color: "var(--kh-ink-900)" }}>
                  {k.firstname} {k.lastname}
                </div>
                <div style={{ fontSize: 11.5, color: "var(--kh-ink-500)", marginTop: 2 }}>
                  {k.date_of_birth ? `${ageYears(k.date_of_birth)} yrs · Born ${formatDate(k.date_of_birth)}` : "—"}
                </div>
              </div>
              {k.personal_number && (
                <span title="External reference" style={{ fontSize: 11, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)" }}>
                  Ref {k.personal_number}
                </span>
              )}
              <span aria-hidden style={{ color: "var(--kh-ink-400)", fontSize: 14 }}>→</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

function CustodyFileUpload({ parentId, familyId }: { parentId: string; familyId: string }) {
  const router = useRouter()
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState("")

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    setError("")
    try {
      const fd = new FormData()
      fd.append("file", file)
      fd.append("parent_id", parentId)
      fd.append("family_id", familyId)
      // The category is what marks the guardian's custody file as uploaded (lib/custody.ts).
      fd.append("category", "custody")
      const docRes = await fetch("/api/documents", { method: "POST", body: fd })
      if (!docRes.ok) throw new Error()

      router.refresh()
    } catch {
      setError("Upload failed. Please try again.")
    } finally {
      setUploading(false)
      e.target.value = ""
    }
  }

  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      <input type="file" id={`custody-upload-${parentId}`} style={{ display: "none" }} onChange={handleUpload} />
      <label htmlFor={`custody-upload-${parentId}`} style={{ cursor: uploading ? "not-allowed" : "pointer" }}>
        <span className="kh-status-badge" style={{ background: "#FDF0E3", color: "#B0631A" }}>
          <span className="kh-pill-dot" style={{ background: "#D2892F" }} />
          {uploading ? "Uploading…" : "⚠ Upload custody file"}
        </span>
      </label>
      {error && <span style={{ fontSize: 11, color: "#D2592F" }}>{error}</span>}
    </span>
  )
}

function ParentsCard({ parents, familyId, showButton }: { parents: FamilyParent[]; familyId: string, showButton: boolean }) {
  return (
    <div className="kh-card" style={{ padding: "18px 20px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
        <span className="kh-card-title">Parents & Guardians</span>
        {showButton ? (
          <AddParentButton familyId={familyId} />
        ) : null}
      </div>
      {parents.length === 0 ? (
        <p style={{ fontSize: 13, color: "var(--kh-ink-400)", margin: 0 }}>No parents added yet.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {parents.map((p, i) => (
            <div key={p.id} style={{
              padding: "13px 16px", borderRadius: 12,
              border: `1px solid ${i === 0 ? "#F0C4A8" : "var(--kh-border)"}`,
              background: "linear-gradient(180deg,#FEF0E8,var(--kh-surface) 60%)",
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                <div style={{
                  width: 36, height: 36, borderRadius: 9, flexShrink: 0,
                  background: "var(--kh-ink-100)",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 13, fontWeight: 700, color: "var(--kh-ink-600)",
                }}>
                  {p.firstname[0]}{p.lastname[0]}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: 13, color: "var(--kh-ink-900)" }}>
                    {p.firstname} {p.lastname}
                  </div>
                  <div style={{ fontSize: 11.5, color: "var(--kh-ink-500)", marginTop: 1 }}>{p.phone_number}</div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  {p.pick_up && (
                    <span className="kh-status-badge" style={{ background: "#E8F5EC", color: "#3A8C50" }}>
                      <span className="kh-pill-dot" style={{ background: "#3A8C50" }} />
                      Pickup
                    </span>
                  )}
                  <span className="kh-status-badge" style={{
                    background: p.is_active ? "#E8F5EC" : "#F0EDE8",
                    color: p.is_active ? "#3A8C50" : "#7A7368",
                  }}>
                    <span className="kh-pill-dot" style={{ background: p.is_active ? "#3A8C50" : "#9E968A" }} />
                    {p.is_active ? "Active" : "Inactive"}
                  </span>
                  {showButton ? (
                    <EditParentButton parent={p} />
                  ) : null}
                </div>
              </div>
              {p.has_legal_custody && (
                <div style={{ marginBottom: 10 }}>
                  {p.custody_file_uploaded ? (
                    <span className="kh-status-badge" style={{ background: "#E8F5EC", color: "#3A8C50" }}>
                      <span className="kh-pill-dot" style={{ background: "#3A8C50" }} />
                      Custody file on record
                    </span>
                  ) : showButton ? (
                    <CustodyFileUpload parentId={p.id} familyId={familyId} />
                  ) : (
                    <span
                      title="Proof of legal custody hasn't been uploaded yet"
                      className="kh-status-badge"
                      style={{ background: "#FDF0E3", color: "#B0631A" }}
                    >
                      <span className="kh-pill-dot" style={{ background: "#D2892F" }} />
                      ⚠ Custody file needed
                    </span>
                  )}
                </div>
              )}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px 16px" }}>
                {[
                  ["Email", p.email || "—"],
                  ["Work phone", p.work_phone_number || "—"],
                  ["Address", p.address || "—"],
                  ["Date of birth", formatDate(p.date_of_birth)],
                  // Only shown when filled — it's an optional reference, not a required ID.
                  ...(p.personal_number ? [["External reference", p.personal_number]] : []),
                ].map(([label, value]) => (
                  <div key={label}>
                    <div style={{ fontSize: 10.5, color: "var(--kh-ink-400)", textTransform: "uppercase", letterSpacing: ".05em" }}>{label}</div>
                    <div style={{ fontSize: 12.5, color: "var(--kh-ink-800)", marginTop: 1 }}>{value}</div>
                  </div>
                ))}
                {p.has_legal_custody && p.custody_notes && (
                  <div style={{ gridColumn: "1 / -1" }}>
                    <div style={{ fontSize: 10.5, color: "var(--kh-ink-400)", textTransform: "uppercase", letterSpacing: ".05em" }}>Custody notes</div>
                    <div style={{ fontSize: 12.5, color: "var(--kh-ink-800)", marginTop: 1 }}>{p.custody_notes}</div>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function BillingCard({ family }: { family: FamilyDetail }) {
  return (
    <div className="kh-card" style={{ padding: "18px 20px" }}>
      <div style={{ marginBottom: 14 }}>
        <span className="kh-card-title">Billing</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        {[
          ["Plan", family.plan],
          ["Balance due", formatMoney(family.balance, "CHF ")],
          ["Since", formatMonthYear(family.created_at)],
          ["Status", family.status],
        ].map(([label, value]) => (
          <div key={label} style={{ padding: "10px 14px", borderRadius: 10, background: "var(--kh-ink-50)", border: "1px solid var(--kh-border)" }}>
            <div style={{ fontSize: 10.5, color: "var(--kh-ink-400)", textTransform: "uppercase", letterSpacing: ".05em", display: "flex", alignItems: "center" }}>
              {label}
              {BILLING_FIELD_TOOLTIPS[label] && (
                <KhTooltip label={`What is ${label}?`}>{BILLING_FIELD_TOOLTIPS[label]}</KhTooltip>
              )}
            </div>
            <div style={{
              fontSize: 14, fontWeight: 600, marginTop: 4,
              color: label === "Balance due" && family.balance > 0 ? "#C0392B" : "var(--kh-ink-900)",
            }}>{value}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

function OverviewTab({ family, canEdit }: { family: FamilyDetail; canEdit: boolean }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
      <ChildrenCard kids={family.kids} familyId={family.id} canEdit={canEdit} />
      <ParentsCard parents={family.parents} familyId={family.id} showButton={false} />
      <BillingCard family={family} />
      <div className="kh-card" style={{ padding: "18px 20px" }}>
        <div style={{ marginBottom: 14 }}>
          <span className="kh-card-title">Documents</span>
        </div>
        <p style={{ fontSize: 13, color: "var(--kh-ink-400)", margin: 0 }}>No documents uploaded yet.</p>
      </div>
    </div>
  )
}

// Scoped to this family: its own record, parents, kids, their documents and billing records
// (GET /api/families/:id/activity), plus waitlist→class transfers derived live from waitlists.
function ActivityTab({ familyId }: { familyId: string }) {
  const [activities, setActivities] = useState<Activities[] | null>(null)
  const [transfers, setTransfers] = useState<ClassTransferEvent[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let cancelled = false
    const getJson = (url: string) => fetch(url).then((r) => {
      if (!r.ok) throw new Error("Failed")
      return r.json()
    })
    Promise.all([
      getJson(`/api/families/${familyId}/activity`),
      getJson(`/api/families/${familyId}/waitlist-transfers`),
    ])
      .then(([acts, trans]: [Activities[], ClassTransferEvent[]]) => {
        if (cancelled) return
        setActivities(Array.isArray(acts) ? acts : [])
        setTransfers(Array.isArray(trans) ? trans : [])
      })
      .catch(() => { if (!cancelled) setError(true) })
    return () => { cancelled = true }
  }, [familyId])

  const loading = activities === null || transfers === null
  const empty = !loading && activities.length === 0 && transfers.length === 0
  const rowStyle: React.CSSProperties = {
    display: "flex", alignItems: "flex-start", gap: 12,
    padding: "12px 14px", borderRadius: 12,
    border: "1px solid var(--kh-border)", background: "var(--kh-ink-50)",
  }
  const iconStyle: React.CSSProperties = {
    width: 32, height: 32, borderRadius: 9, flexShrink: 0,
    background: "var(--kh-peach-bg)", color: "var(--kh-peach-d)",
    display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15,
  }

  return (
    <div className="kh-card" style={{ padding: "18px 20px" }}>
      <div style={{ marginBottom: 14 }}>
        <span className="kh-card-title">Activity</span>
        <p style={{ fontSize: 12, color: "var(--kh-ink-400)", margin: "4px 0 0" }}>
          Changes to this family, its parents, children, documents and billing records
        </p>
      </div>

      {error ? (
        <p style={{ fontSize: 13, color: "var(--kh-ink-400)", margin: 0 }}>Couldn&apos;t load activity.</p>
      ) : loading ? (
        <p style={{ fontSize: 13, color: "var(--kh-ink-400)", margin: 0 }}>Loading…</p>
      ) : empty ? (
        <p style={{ fontSize: 13, color: "var(--kh-ink-400)", margin: 0 }}>No activity yet.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {transfers.map((t) => (
            <div key={t.waitlist_id} style={rowStyle}>
              <div style={iconStyle}>↪</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, color: "var(--kh-ink-900)" }}>
                  <strong>{t.kid_name}</strong> was on the waitlist for <strong>{t.waitlisted_class_name}</strong>, but is now enrolled in <strong>{t.current_class_name}</strong>.
                </div>
                <div style={{ fontSize: 11, color: "var(--kh-ink-400)", marginTop: 4, fontFamily: "var(--kh-font-mono)" }}>
                  Waitlisted {formatDate(t.waitlisted_at)}
                </div>
              </div>
            </div>
          ))}
          {activities.map((a) => (
            <div key={a.id} style={rowStyle}>
              <div style={{ ...iconStyle, background: "var(--kh-ink-100)", color: "var(--kh-ink-600)" }}>•</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, color: "var(--kh-ink-900)", overflowWrap: "anywhere" }}>{a.activity}</div>
                <div style={{ fontSize: 11, color: "var(--kh-ink-400)", marginTop: 4, fontFamily: "var(--kh-font-mono)" }}>
                  {formatDate(a.created_at)} · {timeAgo(a.created_at)}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default function FamilyTabs({ family, canEdit, billing = { view: false, edit: false, full: false } }: {
  family: FamilyDetail
  canEdit: boolean
  /** The billing permission (the Billing tab needs at least view). */
  billing?: { view: boolean; edit: boolean; full: boolean }
}) {
  const searchParams = useSearchParams()
  const [tab, setTab] = useState<Tab>(matchTab(TABS, searchParams.get("tab")) ?? "Overview")

  return (
    <>
      {/* Tab strip */}
      <div style={{
        display: "flex", gap: 2, padding: "0 28px",
        borderBottom: "1px solid var(--kh-border)",
        background: "var(--kh-surface)",
      }}>
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            style={{
              padding: "12px 16px",
              fontSize: 13, fontWeight: tab === t ? 600 : 400,
              color: tab === t ? "var(--kh-ink-900)" : "var(--kh-ink-500)",
              borderTop: "none", borderLeft: "none", borderRight: "none",
              borderBottom: tab === t ? "2px solid var(--kh-ink-900)" : "2px solid transparent",
              background: "none", borderRadius: 0,
              cursor: "pointer", transition: "color .15s",
            }}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Tab body */}
      <div style={{ padding: "20px 28px" }}>
        {tab === "Overview" && <OverviewTab family={family} canEdit={canEdit} />}
        {tab === "Documents" && <DocumentsTab familyId={family.id} title="Family documents" canEdit={canEdit} />}
        {tab === "Parents" && <ParentsCard parents={family.parents} familyId={family.id} showButton={canEdit} />}
        {tab === "Activity" && <ActivityTab familyId={family.id} />}
        {tab === "Billing" && (billing.view
          ? <FamilyBillingTab familyId={family.id} canEdit={billing.edit} canManage={billing.full} />
          : <p style={{ fontSize: 13, color: "var(--kh-ink-400)" }}>You don&apos;t have access to billing.</p>)}
      </div>
    </>
  )
}