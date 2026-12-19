import { NextRequest, NextResponse } from "next/server"
import { ZodError } from "zod"
import { getTenant } from "@/lib/get-tenant"
import { KidAttendanceService } from "@/app/api/modules/kid_attendance/kid_attendance.service"
import { upsertKidAttendanceSchema } from "@/app/api/modules/kid_attendance/kid_attendance.validation"
import { can } from "@/lib/permissions/can"
import { KidCareService, PickupNotAllowedError } from "@/app/api/modules/kid_care/kid_care.service"
import { loadKid } from "@/app/api/children/_shared"

type Params = { params: Promise<{ id: string; date: string }> }

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id, date } = await params

    const allowed = await can(session, "attendance", "view", id)
    if (!allowed) return NextResponse.json({ error: "You don't have permission to view attendance for this class" }, { status: 403 })

    const rows = await KidAttendanceService.getForClassAndDate(session.tenant_id, id, date)
    return NextResponse.json(rows)
  } catch (error) {
    const status = error instanceof Error && error.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: error instanceof Error ? error.message : "Error" }, { status })
  }
}

export async function PUT(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id, date } = await params

    const allowed = await can(session, "attendance", "edit", id)
    if (!allowed) return NextResponse.json({ error: "You don't have permission to edit attendance for this class" }, { status: 403 })

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "Invalid date" }, { status: 400 })
    const parsed = upsertKidAttendanceSchema.parse(await req.json())

    // The child must be in this class (and this tenant).
    const kid = await loadKid(session.tenant_id, parsed.kid_id)
    if (!kid || kid.class_id !== id) return NextResponse.json({ error: "Child not found in this class" }, { status: 404 })

    // Check-out: the chosen person must still be an authorised pickup today (guardian without a
    // restriction, or an authorised pickup valid on this date). Never trust the client's list.
    let pickedUpBy: { type: "guardian" | "authorised_pickup"; id: string; name: string } | null = null
    if (parsed.action === "check_out" && parsed.picked_up_by) {
      const person = await KidCareService.resolvePickup(session.tenant_id, kid, parsed.picked_up_by, date)
      pickedUpBy = { type: person.type, id: person.id, name: person.name }
    }

    const record = await KidAttendanceService.upsertForKid({
      kid_id: parsed.kid_id,
      class_id: id,
      date,
      tenant_id: session.tenant_id,
      action: parsed.action,
      performed_by: session.sub,
      picked_up_by: pickedUpBy,
      pickup_note: parsed.pickup_note,
      absent_reason: parsed.absent_reason,
    })
    return NextResponse.json(record)
  } catch (error) {
    if (error instanceof PickupNotAllowedError) return NextResponse.json({ error: error.message }, { status: 409 })
    if (error instanceof ZodError) return NextResponse.json({ error: error.issues[0]?.message ?? "Validation error" }, { status: 400 })
    const status = error instanceof Error && error.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: error instanceof Error ? error.message : "Error" }, { status })
  }
}
