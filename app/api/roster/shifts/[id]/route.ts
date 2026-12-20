import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { StaffShiftsService } from "@/app/api/modules/staff_shifts/staff_shifts.service"
import { forbidden, readBody, rosterErrorResponse } from "../../_shared"

type Params = { params: Promise<{ id: string }> }

// PATCH /api/roster/shifts/:id — edit (any field) or cancel ({ status: "cancelled" }).
export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    if (!(await can(session, "roster", "edit"))) return forbidden()
    const { id } = await params
    const { shift, warnings, before } = await StaffShiftsService.update({ tenantId: session.tenant_id, userId: session.sub }, id, await readBody(req))
    const cancelled = shift.status === "cancelled" && before.status !== "cancelled"
    logActivity(session, "updated", "Shift", `${shift.user_name}, ${shift.date} ${shift.start}–${shift.end}`, { id: shift.user_id }, {
      action: cancelled ? "cancelled" : undefined,
      metadata: { shift_id: id, status: shift.status, from: `${before.date} ${before.start}–${before.end}`, leave_warning: warnings.length > 0 },
    })
    return NextResponse.json({ shift, warnings })
  } catch (e) {
    return rosterErrorResponse(e, "Failed to save the shift")
  }
}

// DELETE — removes a shift entered by mistake (cancelling keeps it on record).
export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    if (!(await can(session, "roster", "full"))) return forbidden("You don't have permission to delete shifts")
    const { id } = await params
    const shift = await StaffShiftsService.delete(session.tenant_id, id)
    logActivity(session, "deleted", "Shift", `${shift.user_name}, ${shift.date} ${shift.start}–${shift.end}`, { id: shift.user_id }, { metadata: { shift_id: id } })
    return NextResponse.json({ success: true })
  } catch (e) {
    return rosterErrorResponse(e, "Failed to delete the shift")
  }
}
