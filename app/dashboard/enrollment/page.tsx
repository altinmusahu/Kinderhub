import Link from "next/link"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { verifyToken, cookieName } from "@/lib/auth"
import { getMyPermissionLevel } from "@/lib/permissions/can"
import { AccessDenied } from "@/app/components/dashboard/AccessDenied"
import MobileMenuButton from "@/app/components/dashboard/MobileMenuButton"
import { FeatureVideoButton } from "@/app/components/dashboard/FeatureVideoButton"
import { WaitlistService } from "@/app/api/modules/waitlist/waitlist.service"
import { KidBookingsRepository } from "@/app/api/modules/kid_bookings/kid_bookings.repository"
import { LocationService } from "@/app/api/modules/locations/location.service"
import { ContractTemplatesService } from "@/app/api/modules/contract_templates/contract_templates.service"
import { CurrencyService } from "@/app/api/modules/currency/currency.service"
import { KidsService } from "@/app/api/modules/kids/kids.service"
import { TenantSettingsService } from "@/app/api/modules/tenant_settings/tenant_settings.service"
import { scheduleWeekdays } from "@/lib/bookings"
import { EnrollmentBoard } from "./components/EnrollmentBoard"

export default async function EnrollmentPage({ searchParams }: { searchParams: Promise<{ class?: string }> }) {
  const store = await cookies()
  const token = store.get(cookieName())?.value ?? null
  if (!token) redirect("/login")
  const session = await verifyToken(token)
  if (!session) redirect("/login")
  const tenantId = session.tenant_id

  const [level, settingsLevel] = await Promise.all([
    getMyPermissionLevel(session, "enrollment"),
    getMyPermissionLevel(session, "settings"),
  ])
  if (level === "none" || level === "own_only") return <AccessDenied />
  const { class: classFilter } = await searchParams

  const [entries, classes, locations, templates, currencies, kids, weights, units] = await Promise.all([
    WaitlistService.list(tenantId, { include_closed: true }),
    KidBookingsRepository.listClasses(tenantId),
    LocationService.getAll(tenantId),
    ContractTemplatesService.getAllActive(tenantId),
    CurrencyService.getAll(tenantId),
    KidsService.getAll(tenantId),
    TenantSettingsService.get(tenantId, "enrollment.priority_weights"),
    TenantSettingsService.get(tenantId, "booking.day_units"),
  ])

  return (
    <div className="kh-page">
      <header className="kh-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <MobileMenuButton />
          <nav className="kh-breadcrumb">
            <span className="kh-breadcrumb-parent">Kinderhub</span>
            <span className="kh-breadcrumb-sep">/</span>
            <span className="kh-breadcrumb-current">Enrollment</span>
          </nav>
        </div>
        <div className="kh-topbar-right">
          <FeatureVideoButton slug="enrollment" />
          <Link href="/dashboard/classes/forecast" className="kh-btn">Place forecast</Link>
        </div>
      </header>

      <div className="kh-content">
        <div>
          <h1 className="kh-h1">Enrollment</h1>
          <p className="kh-sub">Enquiries, tours, offers and contracts: from first contact to a signed place.</p>
        </div>
        <EnrollmentBoard
          initial={entries}
          classes={classes.map((c) => ({ id: c.id, name: c.name, capacity: c.capacity, weekdays: scheduleWeekdays(c.schedule) }))}
          locations={locations.map((l) => ({ id: l.id, name: l.name }))}
          templates={templates.map((t) => ({ id: t.id, name: t.name, is_default: t.is_default, language: t.language }))}
          currencies={currencies.map((c) => ({ id: c.id, currency: c.currency }))}
          kids={kids.filter((k) => k.status !== "left").map((k) => ({ id: k.id, name: `${k.firstname} ${k.lastname}`.trim(), date_of_birth: k.date_of_birth }))}
          weights={weights}
          units={units}
          initialClass={classFilter ?? null}
          canEdit={level === "edit" || level === "full"}
          canDelete={level === "full"}
          canEditSettings={settingsLevel === "edit" || settingsLevel === "full"}
        />
      </div>
    </div>
  )
}
