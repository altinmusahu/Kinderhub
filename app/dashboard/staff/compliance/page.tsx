import Link from "next/link"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { verifyToken, cookieName } from "@/lib/auth"
import { getMyPermissionLevel } from "@/lib/permissions/can"
import { AccessDenied } from "@/app/components/dashboard/AccessDenied"
import MobileMenuButton from "@/app/components/dashboard/MobileMenuButton"
import { ComplianceBoard } from "./components/ComplianceBoard"

export const dynamic = "force-dynamic"

export default async function StaffCompliancePage() {
  const store = await cookies()
  const token = store.get(cookieName())?.value ?? null
  if (!token) redirect("/login")
  const session = await verifyToken(token)
  if (!session) redirect("/login")
  const [level, settingsLevel] = await Promise.all([getMyPermissionLevel(session, "staff_checks"), getMyPermissionLevel(session, "settings")])
  if (level === "none" || level === "own_only") return <AccessDenied />
  const canEdit = level === "edit" || level === "full"

  return (
    <div className="kh-page">
      <header className="kh-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <MobileMenuButton />
          <nav className="kh-breadcrumb">
            <span className="kh-breadcrumb-parent">Kinderhub</span>
            <span className="kh-breadcrumb-sep">/</span>
            <Link href="/dashboard/staff" className="kh-breadcrumb-parent" style={{ textDecoration: "none" }}>Staff</Link>
            <span className="kh-breadcrumb-sep">/</span>
            <span className="kh-breadcrumb-current">Compliance</span>
          </nav>
        </div>
      </header>
      <div className="kh-content">
        <div>
          <h1 className="kh-h1">Staff checks</h1>
          <p className="kh-sub">Diplomas, first aid and criminal-record checks: what is missing, expiring or expired. Confidential — every view is logged.</p>
        </div>
        <ComplianceBoard canEditRules={canEdit && (settingsLevel === "edit" || settingsLevel === "full")} />
      </div>
    </div>
  )
}
