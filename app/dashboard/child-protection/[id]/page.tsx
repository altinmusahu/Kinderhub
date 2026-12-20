import Link from "next/link"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { verifyToken, cookieName } from "@/lib/auth"
import { isChildProtectionLead } from "@/lib/permissions/child-protection"
import { AccessDenied } from "@/app/components/dashboard/AccessDenied"
import MobileMenuButton from "@/app/components/dashboard/MobileMenuButton"
import { ConcernView } from "../components/ConcernView"

export const dynamic = "force-dynamic"

// One concern: Owner + child-protection leads only. The data loads client-side through the API,
// which logs the view (D6).
export default async function ConcernPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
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
            <Link href="/dashboard/child-protection" className="kh-breadcrumb-parent" style={{ textDecoration: "none" }}>Child protection</Link>
            <span className="kh-breadcrumb-sep">/</span>
            <span className="kh-breadcrumb-current">Concern</span>
          </nav>
        </div>
      </header>
      <div className="kh-content">
        <ConcernView id={id} />
      </div>
    </div>
  )
}
