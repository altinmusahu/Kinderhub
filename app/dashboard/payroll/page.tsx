import { redirect } from "next/navigation"
import MobileMenuButton from "@/app/components/dashboard/MobileMenuButton"
import { getTenant } from "@/lib/get-tenant"
import { getMyPermissionLevel } from "@/lib/permissions/can"
import { localToday } from "@/lib/zurich-time"
import { PayrollBoard } from "./PayrollBoard"

export const dynamic = "force-dynamic"

export default async function PayrollPage() {
  const session = await getTenant().catch(() => null)
  if (!session) redirect("/login")
  const level = await getMyPermissionLevel(session, "payroll")
  const manages = level === "full" || level === "edit" || level === "view"
  return <div className="kh-page">
    <header className="kh-topbar">
      <nav className="kh-breadcrumb">
        <MobileMenuButton />
        <span className="kh-breadcrumb-parent">Kinderhub</span>
        <span className="kh-breadcrumb-sep">/</span>
        <span className="kh-breadcrumb-current">Payslips</span>
      </nav>
    </header>
    <div className="kh-content">
      <div>
        <h1 className="kh-h1">{manages ? "Payroll" : "My payslips"}</h1>
        <p className="kh-sub">{manages ? "Prepare monthly payslips and export approved amounts. " : ""}Access to pay information is logged.</p>
      </div>
      <PayrollBoard today={localToday()} level={manages ? level : "none"} />
    </div>
  </div>
}
