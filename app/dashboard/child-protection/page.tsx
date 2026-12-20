import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { verifyToken, cookieName } from "@/lib/auth"
import { isChildProtectionLead } from "@/lib/permissions/child-protection"
import { AccessDenied } from "@/app/components/dashboard/AccessDenied"
import MobileMenuButton from "@/app/components/dashboard/MobileMenuButton"
import { ChildProtectionBoard } from "./components/ChildProtectionBoard"

export const dynamic = "force-dynamic"

// Owner + child-protection leads only (never through a role).
export default async function ChildProtectionPage() {
  const store = await cookies()
  const token = store.get(cookieName())?.value ?? null
  if (!token) redirect("/login")
  const session = await verifyToken(token)
  if (!session) redirect("/login")
  if (!(await isChildProtectionLead(session))) return <AccessDenied />

  return (
    <div className="kh-page">
      <header className="kh-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <MobileMenuButton />
          <nav className="kh-breadcrumb">
            <span className="kh-breadcrumb-parent">Kinderhub</span>
            <span className="kh-breadcrumb-sep">/</span>
            <span className="kh-breadcrumb-current">Child protection</span>
          </nav>
        </div>
      </header>
      <div className="kh-content">
        <div>
          <h1 className="kh-h1">Child protection</h1>
          <p className="kh-sub">Concerns reported by the team. Restricted to the Owner and the named leads; every view is logged.</p>
        </div>
        <ChildProtectionBoard />
      </div>
    </div>
  )
}
