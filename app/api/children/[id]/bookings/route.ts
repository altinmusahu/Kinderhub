import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { canViewKid } from "@/lib/permissions/kid-access"
import { describeDays } from "@/lib/bookings"
import { KidBookingsService } from "@/app/api/modules/kid_bookings/kid_bookings.service"
import { canOverrideAgeFor, enrollmentErrorResponse, forbidden, readBody } from "@/app/api/enrollment/_shared"
import { kidName, loadKid, notFound } from "../../_shared"

type Params = { params: Promise<{ id: string }> }

// GET /api/children/:id/bookings — the child's weekday bookings (newest first) + day units.
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    if (!(await canViewKid(session, kid)) && !(await can(session, "enrollment", "view"))) {
      return forbidden("You don't have permission to view this child")
    }
    const [bookings, units] = await Promise.all([
      KidBookingsService.listForKid(session.tenant_id, kid.id),
      KidBookingsService.dayUnits(session.tenant_id),
    ])
    return NextResponse.json({ bookings, day_units: units, can_edit: await can(session, "enrollment", "edit") })
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to load bookings")
  }
}

// POST /api/children/:id/bookings — new booking (saveBookingSchema). An active booking is
// checked per weekday against the class capacity; earlier active bookings end the day before.
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    if (!(await can(session, "enrollment", "edit"))) return forbidden("You don't have permission to change bookings")
    const { id } = await params
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    const body = await readBody(req)
    const classId = (body as { class_id?: unknown })?.class_id
    const saved = await KidBookingsService.save({
      tenantId: session.tenant_id, userId: session.sub, kidId: kid.id, input: body,
      canOverrideAge: await canOverrideAgeFor(session, typeof classId === "string" ? classId : null),
    })
    logActivity(session, "added", "Booking", `${kidName(kid)} → ${saved.cls.name}`, { id: kid.id }, {
      metadata: {
        booking_id: saved.booking.id, status: saved.booking.status, days: describeDays(saved.booking.days),
        care_percentage: saved.booking.care_percentage, age_range_overridden: saved.overridden,
      },
    })
    return NextResponse.json(saved.booking, { status: 201 })
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to save booking")
  }
}
