"use client"

import { useState } from "react"
import { useSearchParams } from "next/navigation"
import { matchTab } from "@/lib/tabs"
import type { KidDiet } from "@/app/api/modules/kids/kids.types"
import { DocumentsTab } from "@/app/dashboard/staff/[id]/components/DocumentsTab"
import { OverviewTab, type OverviewKid } from "./components/OverviewTab"
import { HealthTab } from "./components/HealthTab"
import { PickupTab } from "./components/PickupTab"
import { AttendanceHistoryTab } from "./components/AttendanceHistoryTab"
import { ActivityList } from "./components/ActivityList"
import { KidIncidentsTab } from "./components/IncidentsTab"
import { BookingsTab, type BookingClassOption } from "./components/BookingsTab"
import { ConsentsTab } from "./components/ConsentsTab"
import { SubsidiesTab } from "./components/SubsidiesTab"

const TABS = ["Overview", "Bookings", "Subsidies", "Health", "Pickup & contacts", "Consents", "Attendance", "Incidents", "Documents", "Activity"] as const
type Tab = typeof TABS[number]

type Person = { id: string; name: string }

export default function KidTabs(props: {
  kid: OverviewKid & { name: string }
  diet: KidDiet
  guardians: (Person & { phone_number: string | null })[]
  staff: Person[]
  viewerId: string
  access: { health: boolean; attendance: boolean; incidents: boolean; documents: boolean; documentsEdit: boolean; careEdit: boolean; bookingsEdit: boolean; subsidies?: boolean; subsidiesEdit?: boolean }
  bookingClasses: BookingClassOption[]
}) {
  const { kid, access } = props
  const visible = TABS.filter((t) =>
    (t !== "Health" || access.health) && (t !== "Subsidies" || !!access.subsidies) && (t !== "Attendance" || access.attendance) && (t !== "Incidents" || access.incidents) && (t !== "Documents" || access.documents))
  const searchParams = useSearchParams()
  const requested = matchTab(TABS, searchParams.get("tab")) ?? "Overview"
  const [tab, setTab] = useState<Tab>(visible.includes(requested) ? requested : "Overview")

  return (
    <>
      <div role="tablist" className="kh-table-scroll" style={{ display: "flex", gap: 2, padding: "0 28px", borderBottom: "1px solid var(--kh-border)", background: "var(--kh-surface)", overflowX: "auto" }}>
        {visible.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            style={{
              padding: "12px 16px", fontSize: 13, fontWeight: tab === t ? 600 : 400, whiteSpace: "nowrap",
              color: tab === t ? "var(--kh-ink-900)" : "var(--kh-ink-500)",
              border: "none", borderBottom: tab === t ? "2px solid var(--kh-ink-900)" : "2px solid transparent",
              background: "none", borderRadius: 0, cursor: "pointer",
            }}>
            {t}
          </button>
        ))}
      </div>
      <div style={{ padding: "20px 28px" }}>
        {tab === "Overview" && <OverviewTab kid={kid} diet={props.diet} canEditCare={access.careEdit} guardians={props.guardians} />}
        {tab === "Bookings" && <BookingsTab kidId={kid.id} canEdit={access.bookingsEdit} classes={props.bookingClasses} />}
        {tab === "Subsidies" && access.subsidies && <SubsidiesTab kidId={kid.id} canEdit={!!access.subsidiesEdit} />}
        {tab === "Health" && access.health && <HealthTab kidId={kid.id} kidName={kid.name} guardians={props.guardians} staff={props.staff} viewerId={props.viewerId} />}
        {tab === "Pickup & contacts" && <PickupTab kidId={kid.id} kidName={kid.name} />}
        {tab === "Attendance" && access.attendance && <AttendanceHistoryTab kidId={kid.id} />}
        {tab === "Incidents" && access.incidents && <KidIncidentsTab kidId={kid.id} />}
        {tab === "Consents" && <ConsentsTab kidId={kid.id} />}
        {tab === "Documents" && access.documents && <DocumentsTab kidId={kid.id} title={`${kid.name}'s documents`} canEdit={access.documentsEdit} />}
        {tab === "Activity" && <ActivityList kidId={kid.id} />}
      </div>
    </>
  )
}
