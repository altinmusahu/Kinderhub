import { cookies } from "next/headers"
import Link from "next/link"
import AddStaffModal from "@/components/ui/AddStaffModal"
import ExportStaffButton from "@/app/components/dashboard/ExportStaffButton"
import { UserService } from "@/app/api/modules/user/user.service"
import { LeaveRequestsService } from "@/app/api/modules/leave_requests/leave_requests.service"
import { verifyToken, cookieName } from "@/lib/auth"
import { redirect } from "next/navigation"
import { SalaryTrackingRepository } from "@/app/api/modules/salary_tracking/salary_tracking.repository"
import { canViewStaffPay } from "@/lib/permissions/payroll"
import { auditPayroll } from "@/app/api/modules/payroll/payroll.audit"
import MobileMenuButton from "@/app/components/dashboard/MobileMenuButton"
import { AccessDenied } from "@/app/components/dashboard/AccessDenied"
import { hasAnyAccess, getMyPermissionLevel } from "@/lib/permissions/can"
import { StaffPageTabs } from "./components/StaffPageTabs"

export default async function StaffPage() {
  const store = await cookies()
  const token = store.get(cookieName())?.value ?? null

  if (!token) {
    redirect("/login")
  }

  const session = await verifyToken(token)

  if(!session) {
    redirect("/login")
  }

  const { tenant_id } = session!

  const allowed = await hasAnyAccess(session!, "staff")
  if (!allowed) return <AccessDenied />

  const level = await getMyPermissionLevel(session!, "staff")
  const showLeavesTab = level === "edit" || level === "full"
  const rosterLevel = await getMyPermissionLevel(session!, "roster")
  const showRoster = rosterLevel !== "none" && rosterLevel !== "own_only"
  const checksLevel = await getMyPermissionLevel(session!, "staff_checks")
  const showChecks = checksLevel !== "none" && checksLevel !== "own_only"

  const [allUsers, leaveRequests, leaveSummary] = await Promise.all([
    UserService.getUsersWithWorkTrackingAndDepartment(tenant_id),
    showLeavesTab ? LeaveRequestsService.getAllForTenant(tenant_id) : Promise.resolve([]),
    showLeavesTab ? LeaveRequestsService.getSummaryForTenant(tenant_id) : Promise.resolve({ pending: 0, approvedThisMonth: 0, onLeaveToday: 0, requestedThisYear: 0 }),
  ])

  const users = level === "own_only" ? allUsers.filter((u) => u.id === session!.sub) : allUsers
  const seeAllPay = await canViewStaffPay(session)
  const ids = users.filter(u => seeAllPay || u.id === session.sub).map(u => u.id)
  const pay = await SalaryTrackingRepository.directory(tenant_id, ids)
  await auditPayroll(session, "view", "salary", [...pay.keys()])
  const staff = users.map(u => {
    const record = pay.get(u.id)
    return { ...u, salary: record?.salary ?? null, salary_symbol: record?.symbol ?? null, salary_pay_period: record?.pay_period ?? null }
  })

  return (
    <div className="kh-page">
      <header className="kh-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <MobileMenuButton />
          <nav className="kh-breadcrumb">
            <span className="kh-breadcrumb-parent">Kinderhub</span>
            <span className="kh-breadcrumb-sep">/</span>
            <span className="kh-breadcrumb-current">Staff</span>
          </nav>
        </div>
        <div className="kh-topbar-right">
          <button className="kh-btn">≡ Department</button>
          {showRoster && <Link href="/dashboard/staff/roster" className="kh-btn">Roster</Link>}
          {showChecks && <Link href="/dashboard/staff/compliance" className="kh-btn">Compliance</Link>}
          <ExportStaffButton />
          <AddStaffModal />
        </div>
      </header>

      <div className="kh-content">
        {staff.length === 0 ? (
          <div className="kh-card" style={{ padding: "40px 24px", textAlign: "center", color: "var(--kh-ink-400)", fontSize: 13 }}>
            No staff members yet. Add users to see them here.
          </div>
        ) : (
          <StaffPageTabs
            staff={staff}
            showLeavesTab={showLeavesTab}
            initialLeaveRequests={leaveRequests}
            initialLeaveSummary={leaveSummary}
            viewerRole={session!.role}
          />
        )}
      </div>
    </div>
  )
}