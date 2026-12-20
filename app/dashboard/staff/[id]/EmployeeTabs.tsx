"use client"

import { useState } from "react"
import { useSearchParams } from "next/navigation"
import type { UserById } from "@/app/api/modules/user/user.types"
import { PersonalCard }   from "./components/PersonalCard"
import { AccountCard }    from "./components/AccountCard"
import { EmploymentCard } from "./components/EmploymentCard"
import { ScheduleTab }    from "./components/ScheduleTab"
import { DocumentsTab }   from "./components/DocumentsTab"
import { SalaryTab }      from "./components/SalaryTab"
import { SalaryCard } from "./components/SalaryCard"
import { LeavesTab } from "./components/LeavesTab"
import { ComplianceTab } from "./components/ComplianceTab"
import { matchTab } from "@/lib/tabs"

const TABS = ["Overview", "Salary", "Leaves", "Schedule", "Documents", "Compliance"] as const
type Tab = typeof TABS[number]

function MissingRoleBanner({ canManageRoles, onAssign }: { canManageRoles: boolean; onAssign: () => void }) {
  return (
    <div role="alert" style={{
      margin: "20px 28px 0", padding: "11px 14px", borderRadius: 10,
      background: "#FDF6E3", border: "1px solid #F0D080", color: "#8A6200",
      display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", fontSize: 12.5,
    }}>
      <span style={{ flex: "1 1 240px" }}>
        <strong>No permissions role assigned.</strong> This person can&apos;t open any area that needs a permission until they have a role.
        {!canManageRoles && " Ask an Owner or Admin to assign one."}
      </span>
      {canManageRoles && (
        <button className="kh-btn kh-btn--primary" style={{ fontSize: 12 }} onClick={onAssign}>Assign role</button>
      )}
    </div>
  )
}

type AhvAccess = { canView: boolean; canEdit: boolean }

function OverviewTab({ user, userId, canManageRoles, canViewPay, ahvAccess }: { user: UserById; userId: string; canManageRoles: boolean; canViewPay: boolean; ahvAccess: AhvAccess }) {
  const [roleEditRequest, setRoleEditRequest] = useState(0)
  return (
    <>
    {!user.permission_role && <MissingRoleBanner canManageRoles={canManageRoles} onAssign={() => setRoleEditRequest(n => n + 1)} />}
    <div style={{ padding: "20px 28px 40px", display: "grid", gridTemplateColumns: "1.5fr 1fr", gap: 14, alignItems: "start" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <PersonalCard user={user} userId={userId} ahvAccess={ahvAccess} />
        <AccountCard  user={user} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <EmploymentCard user={user} userId={userId} canManageRoles={canManageRoles} editRequest={roleEditRequest} />
        {canViewPay && <SalaryCard salary={user.salary} />}
      </div>
    </div>
    </>
  )
}

export default function EmployeeTabs({ user, userId, canEdit, canManageRoles, canViewPay, canEditPay, ahvAccess, viewerRole, checks }: { user: UserById; userId: string; canEdit: boolean; canManageRoles: boolean; canViewPay: boolean; canEditPay: boolean; ahvAccess: AhvAccess; viewerRole: string; checks: { canView: boolean; canEdit: boolean; canDelete: boolean } }) {
  const searchParams = useSearchParams()
  // Salary tab only for the person themselves or payroll viewers.
  // Compliance (staff checks, D6) only with the staff_checks permission.
  const visibleTabs = TABS.filter((t) => (t !== "Salary" || canViewPay) && (t !== "Compliance" || checks.canView))
  const requested = matchTab(TABS, searchParams.get("tab")) ?? "Overview"
  const [active, setActive] = useState<Tab>(visibleTabs.includes(requested) ? requested : "Overview")

  return (
    <>
      <div className="kh-tabs" style={{ margin: "0 28px" }}>
        {visibleTabs.map(t => (
          <button
            key={t}
            className={`kh-tab${active === t ? " kh-tab--active" : ""}`}
            onClick={() => setActive(t)}
          >
            {t}
          </button>
        ))}
      </div>

      {active === "Overview"  && <OverviewTab  user={user} userId={userId} canManageRoles={canManageRoles} canViewPay={canViewPay} ahvAccess={ahvAccess} />}
      {active === "Salary"    && canViewPay && <SalaryTab    userId={userId} canEdit={canEditPay} />}
      {active === "Leaves"    && <LeavesTab    userId={userId} canReview={canEdit} viewerRole={viewerRole} />}
      {active === "Schedule"  && <ScheduleTab  userId={userId} />}
      {active === "Documents" && <DocumentsTab userId={userId} title="Employees files" canEdit={canEdit} />}
      {active === "Compliance" && checks.canView && <ComplianceTab userId={userId} canEdit={checks.canEdit} canDelete={checks.canDelete} />}
    </>
  )
}
