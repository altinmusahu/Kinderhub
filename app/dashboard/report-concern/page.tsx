import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { verifyToken, cookieName } from "@/lib/auth"
import MobileMenuButton from "@/app/components/dashboard/MobileMenuButton"
import { ReportConcernForm } from "./ReportConcernForm"

export const dynamic = "force-dynamic"

// "Report a concern": every staff member, no permission needed. Write-only (see the form).
export default async function ReportConcernPage() {
  const store = await cookies()
  const token = store.get(cookieName())?.value ?? null
  if (!token) redirect("/login")
  const session = await verifyToken(token)
  if (!session) redirect("/login")

  return (
    <div className="kh-page">
      <header className="kh-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <MobileMenuButton />
          <nav className="kh-breadcrumb">
            <span className="kh-breadcrumb-parent">Kinderhub</span>
            <span className="kh-breadcrumb-sep">/</span>
            <span className="kh-breadcrumb-current">Report a concern</span>
          </nav>
        </div>
      </header>
      <div className="kh-content">
        <div>
          <h1 className="kh-h1">Report a concern about a child</h1>
          <p className="kh-sub">Worried about a child&apos;s wellbeing or safety? Write down what you noticed. It goes straight to the child-protection lead, confidentially.</p>
        </div>
        <ReportConcernForm />
      </div>
    </div>
  )
}
