import Link from "next/link"
import { cookies } from "next/headers"
import { notFound, redirect } from "next/navigation"
import { Ban } from "lucide-react"
import { verifyToken, cookieName } from "@/lib/auth"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { can, getMyPermissionLevel } from "@/lib/permissions/can"
import { canEditKidCare, canViewKid, kidHealthAccess } from "@/lib/permissions/kid-access"
import { canViewIncidentsOf } from "@/lib/permissions/incident-access"
import { KidsService } from "@/app/api/modules/kids/kids.service"
import { KidCareService } from "@/app/api/modules/kid_care/kid_care.service"
import { KidCareRepository } from "@/app/api/modules/kid_care/kid_care.repository"
import { AccessDenied } from "@/app/components/dashboard/AccessDenied"
import MobileMenuButton from "@/app/components/dashboard/MobileMenuButton"
import { formatAgeLong, initialsFromName } from "@/components/ui/helper"
import { NoPhoto } from "@/components/consent/Badges"
import { ConsentService } from "@/app/api/modules/kid_consents/kid_consents.service"
import KidTabs from "./KidTabs"
import { KidBookingsRepository } from "@/app/api/modules/kid_bookings/kid_bookings.repository"
import { scheduleWeekdays } from "@/lib/bookings"

export const dynamic = "force-dynamic"

const STATUS = {
  enrolled: { label: "Enrolled", bg: "#E8F5EC", color: "#3A8C50" },
  waitlist: { label: "Waitlisted", bg: "#FEF3E2", color: "#B07A1A" },
  prospect: { label: "Prospect", bg: "#EAF1FB", color: "#2F5E9E" },
  left: { label: "Left", bg: "#F0EDE8", color: "#7A7368" },
  none: { label: "Not enrolled", bg: "#F0EDE8", color: "#7A7368" },
}

export default async function KidProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const store = await cookies()
  const token = store.get(cookieName())?.value ?? null
  if (!token) redirect("/login")
  const session = await verifyToken(token)
  if (!session) redirect("/login")

  const kid = await KidsService.getProfile(id, session.tenant_id)
  if (!kid) return notFound()
  const ref = { id: kid.id, family_id: kid.family_id, class_id: kid.class_id }
  if (!(await canViewKid(session, ref))) return <AccessDenied />

  const attendanceLevel = await getMyPermissionLevel(session, "attendance")
  const [health, careEdit, restrictions, diet, guardians, docsView, docsEdit, attendance, incidents, photos] = await Promise.all([
    kidHealthAccess(session, ref),
    canEditKidCare(session, ref),
    KidCareService.getRestrictions(session.tenant_id, kid.id),
    KidsService.getDiet(session.tenant_id, kid.id),
    kid.family_id ? KidCareRepository.findGuardians(session.tenant_id, kid.family_id) : Promise.resolve([]),
    can(session, "documents", "view", { kid_id: kid.id }),
    can(session, "documents", "edit", { kid_id: kid.id }),
    kid.class_id ? can(session, "attendance", "view", kid.class_id) : Promise.resolve(attendanceLevel !== "none" && attendanceLevel !== "own_only"),
    canViewIncidentsOf(session, kid.class_id),
    ConsentService.hasConsent(session.tenant_id, kid.id, "photos_internal_app").catch(() => false),
  ])

  // Subsidies follow billing access (amounts, programme invoices).
  const [subsidies, subsidiesEdit] = await Promise.all([can(session, "billing", "view"), can(session, "billing", "edit")])

  // Weekday bookings: visible to anyone who can see the child; edited with enrollment:edit.
  const enrollmentLevel = await getMyPermissionLevel(session, "enrollment")
  const bookingsEdit = enrollmentLevel === "edit" || enrollmentLevel === "full"
  const bookingClasses = bookingsEdit
    ? (await KidBookingsRepository.listClasses(session.tenant_id)).map((c) => ({ id: c.id, name: c.name, weekdays: scheduleWeekdays(c.schedule) }))
    : []

  // Witness picker for medication records: names only, and only for people who can record doses.
  let staff: { id: string; name: string }[] = []
  if (health.edit) {
    const { data } = await supabaseAdmin.from("users").select("id, name, lastname, is_active").eq("tenant_id", session.tenant_id).order("name")
    staff = (data ?? []).filter((u) => u.is_active !== false).map((u) => ({ id: u.id, name: `${u.name} ${u.lastname}` }))
  }

  const name = `${kid.firstname} ${kid.lastname}`
  const status = kid.class_id ? STATUS.enrolled
    : kid.status === "prospect" ? STATUS.prospect
    : kid.waitlisted_class_names.length ? STATUS.waitlist
    : kid.status === "left" ? STATUS.left
    : STATUS.none

  return (
    <div className="kh-page">
      <header className="kh-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <MobileMenuButton />
          <nav className="kh-breadcrumb">
            {kid.family_id ? (
              <>
                <Link href="/dashboard/families" className="kh-breadcrumb-parent" style={{ textDecoration: "none" }}>Families</Link>
                <span className="kh-breadcrumb-sep">/</span>
                <Link href={`/dashboard/families/${kid.family_id}`} className="kh-breadcrumb-parent" style={{ textDecoration: "none" }}>{kid.family_name ?? "Family"}</Link>
              </>
            ) : <span className="kh-breadcrumb-parent">Children</span>}
            <span className="kh-breadcrumb-sep">/</span>
            <span className="kh-breadcrumb-current">{name}</span>
          </nav>
        </div>
      </header>

      <div className="kh-content" style={{ padding: 0, overflow: "auto" }}>
        {restrictions.length > 0 && (
          <div role="alert" style={{ margin: "16px 28px 0", padding: "12px 14px", borderRadius: 12, background: "#FDE2E2", border: "1px solid #F5A3A3", color: "#B42318" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 7, fontWeight: 700, fontSize: 13.5 }}><Ban size={15} /> Pickup restriction</div>
            {restrictions.map((r) => (
              <div key={r.id} style={{ fontSize: 13, marginTop: 4 }}>Do not release {kid.firstname} to <strong>{r.person_name}</strong>{r.note ? ` — ${r.note}` : ""}</div>
            ))}
          </div>
        )}

        <div style={{ padding: "22px 28px 18px", display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap", background: "linear-gradient(180deg, var(--kh-peach-bg) 0%, var(--kh-bg) 90%)", borderBottom: "1px solid var(--kh-border)" }}>
          <div style={{ position: "relative", width: 64, height: 64, borderRadius: 18, flexShrink: 0, background: "linear-gradient(150deg, var(--kh-peach-l), var(--kh-peach))", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "var(--kh-font-serif)", fontSize: 24 }}>
            {initialsFromName(name)}
            {!photos && <NoPhoto />}
          </div>
          <div style={{ flex: 1, minWidth: 220 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <h1 style={{ margin: 0, fontFamily: "var(--kh-font-serif)", fontSize: 30, fontWeight: 400, color: "var(--kh-ink-900)" }}>{name}</h1>
              <span style={{ fontSize: 11.5, fontWeight: 600, padding: "3px 10px", borderRadius: 999, background: status.bg, color: status.color }}>{status.label}</span>
            </div>
            <div style={{ marginTop: 6, fontSize: 13, color: "var(--kh-ink-600)", display: "flex", gap: 14, flexWrap: "wrap" }}>
              <span>{formatAgeLong(kid.date_of_birth) || "Age unknown"}</span>
              {kid.class_id && <Link href={`/dashboard/classes/${kid.class_id}`} style={{ color: "var(--kh-peach-d)" }}>{kid.class_name}</Link>}
              {kid.family_id && <Link href={`/dashboard/families/${kid.family_id}`} style={{ color: "var(--kh-peach-d)" }}>{kid.family_name ?? "Family"}</Link>}
            </div>
          </div>
        </div>

        <KidTabs
          kid={{ ...kid, name }}
          diet={diet}
          guardians={guardians.map((g) => ({ id: g.id, name: g.name, phone_number: g.phone_number }))}
          staff={staff}
          viewerId={session.sub}
          access={{ health: health.view, attendance, incidents, documents: docsView, documentsEdit: docsEdit, careEdit, bookingsEdit, subsidies, subsidiesEdit }}
          bookingClasses={bookingClasses}
        />
      </div>
    </div>
  )
}
