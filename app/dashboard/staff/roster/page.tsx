import Link from "next/link"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { verifyToken, cookieName } from "@/lib/auth"
import { getMyPermissionLevel } from "@/lib/permissions/can"
import { AccessDenied } from "@/app/components/dashboard/AccessDenied"
import MobileMenuButton from "@/app/components/dashboard/MobileMenuButton"
import { FeatureVideoButton } from "@/app/components/dashboard/FeatureVideoButton"
import { RatioRepository } from "@/app/api/modules/ratio/ratio.repository"
import { RatioService } from "@/app/api/modules/ratio/ratio.service"
import { localToday, mondayOf } from "@/lib/zurich-time"
import { RosterBoard } from "./components/RosterBoard"

export const dynamic = "force-dynamic"

export default async function RosterPage({ searchParams }: { searchParams: Promise<{ location?: string; week?: string }> }) {
  const store = await cookies()
  const token = store.get(cookieName())?.value ?? null
  if (!token) redirect("/login")
  const session = await verifyToken(token)
  if (!session) redirect("/login")

  const [level, settingsLevel] = await Promise.all([
    getMyPermissionLevel(session, "roster"),
    getMyPermissionLevel(session, "settings"),
  ])
  if (level === "none" || level === "own_only") return <AccessDenied />
  const canEdit = level === "edit" || level === "full"

  const sp = await searchParams
  const [locations, rules] = await Promise.all([RatioRepository.locations(session.tenant_id), RatioService.rules(session.tenant_id)])
  const location = locations.find((l) => l.id === sp.location)?.id ?? locations[0]?.id ?? null
  const week = mondayOf(sp.week && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? sp.week : localToday())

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
            <span className="kh-breadcrumb-current">Roster</span>
          </nav>
        </div>
        <div className="kh-topbar-right">
          <FeatureVideoButton slug="roster" />
          <Link href={`/dashboard/staff/roster/report${location ? `?location=${location}` : ""}`} className="kh-btn">Compliance report</Link>
        </div>
      </header>
      <div className="kh-content">
        <div>
          <h1 className="kh-h1">Roster</h1>
          <p className="kh-sub">Shifts per location and week, with the planned staff-to-child ratio for every half hour.</p>
        </div>
        {locations.length === 0 ? (
          <div className="kh-card" style={{ padding: "40px 24px", textAlign: "center", color: "var(--kh-ink-400)", fontSize: 13 }}>
            Add a location first: shifts are planned per location.
          </div>
        ) : (
          <RosterBoard
            locations={locations}
            initialLocation={location!}
            initialWeek={week}
            rules={rules}
            canEdit={canEdit}
            canDelete={level === "full"}
            canEditRules={canEdit && (settingsLevel === "edit" || settingsLevel === "full")}
          />
        )}
      </div>
    </div>
  )
}
