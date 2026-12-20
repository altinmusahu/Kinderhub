import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { describeDays } from "@/lib/bookings"
import { KidBookingsService } from "@/app/api/modules/kid_bookings/kid_bookings.service"
import { canOverrideAgeFor, enrollmentErrorResponse, forbidden, readBody } from "@/app/api/enrollment/_shared"
import { kidName, loadKid, notFound } from "../../../_shared"

type Params = { params: Promise<{ id: string; bookingId: string }> }

// PATCH /api/children/:id/bookings/:bookingId — correct a booking (days, dates, status). Saving
// clears the "migrated" flag. Ending: { status: "ended", valid_until }.
export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    if (!(await can(session, "enrollment", "edit"))) return forbidden("You don't have permission to change bookings")
    const { id, bookingId } = await params
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    const body = await readBody(req)
    const classId = (body as { class_id?: unknown })?.class_id
    const saved = await KidBookingsService.save({
      tenantId: session.tenant_id, userId: session.sub, kidId: kid.id, bookingId, input: body,
      canOverrideAge: await canOverrideAgeFor(session, typeof classId === "string" ? classId : null),
    })
    logActivity(session, "updated", "Booking", `${kidName(kid)} → ${saved.cls.name}`, { id: kid.id }, {
      action: saved.booking.status === "ended" ? "ended" : undefined,
      metadata: {
        booking_id: saved.booking.id, status: saved.booking.status, days: describeDays(saved.booking.days),
        care_percentage: saved.booking.care_percentage, age_range_overridden: saved.overridden,
      },
    })
    return NextResponse.json(saved.booking)
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to save booking")
  }
}

// DELETE — only a planned booking (an offer that won't go ahead). Active ones are ended instead.
export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    if (!(await can(session, "enrollment", "edit"))) return forbidden("You don't have permission to change bookings")
    const { id, bookingId } = await params
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    await KidBookingsService.removePlanned(session.tenant_id, kid.id, bookingId)
    logActivity(session, "deleted", "Booking", kidName(kid), { id: kid.id }, { metadata: { booking_id: bookingId } })
    return NextResponse.json({ success: true })
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to delete booking")
  }
}
