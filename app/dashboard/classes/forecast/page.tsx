import Link from "next/link"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { verifyToken, cookieName } from "@/lib/auth"
import { hasAnyAccess } from "@/lib/permissions/can"
import { AccessDenied } from "@/app/components/dashboard/AccessDenied"
import MobileMenuButton from "@/app/components/dashboard/MobileMenuButton"
import { KidBookingsService } from "@/app/api/modules/kid_bookings/kid_bookings.service"
import { ForecastGrid } from "./ForecastGrid"

export const dynamic = "force-dynamic"

export default async function ForecastPage() {
  const store = await cookies()
  const token = store.get(cookieName())?.value ?? null
  if (!token) redirect("/login")
  const session = await verifyToken(token)
  if (!session) redirect("/login")
  // Names every booked and prospective child across all classes: enrollment access.
  if (!(await hasAnyAccess(session, "enrollment"))) return <AccessDenied />

  const data = await KidBookingsService.forecast(session.tenant_id)

  return (
    <div className="kh-page">
      <header className="kh-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <MobileMenuButton />
          <nav className="kh-breadcrumb">
            <span className="kh-breadcrumb-parent">Kinderhub</span>
            <span className="kh-breadcrumb-sep">/</span>
            <Link href="/dashboard/classes" className="kh-breadcrumb-parent" style={{ textDecoration: "none" }}>Classes</Link>
            <span className="kh-breadcrumb-sep">/</span>
            <span className="kh-breadcrumb-current">Forecast</span>
          </nav>
        </div>
        <div className="kh-topbar-right">
          <Link href="/dashboard/enrollment" className="kh-btn">Enrollment</Link>
        </div>
      </header>
      <div className="kh-content">
        <div>
          <h1 className="kh-h1">Place forecast</h1>
          <p className="kh-sub">
            Places booked per class and weekday for the next 12 months (the busiest day of each month), with offers and
            sent contracts shown as +n. Select a number to see the children behind it.
          </p>
        </div>
        <ForecastGrid {...data} />
      </div>
    </div>
  )
}
