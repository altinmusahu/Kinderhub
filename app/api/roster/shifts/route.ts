import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { StaffShiftsService } from "@/app/api/modules/staff_shifts/staff_shifts.service"
import { forbidden, readBody, rosterErrorResponse } from "../_shared"

// POST /api/roster/shifts — { user_id, location_id, class_id?, date, start, end, break_minutes, status?, notes? }
// Local times (Europe/Zurich). 409 ON_LEAVE (approved leave that day) / OVERLAP; pending leave
// comes back as `warnings`.
export async function POST(req: NextRequest) {
  try {
    const session = await getTenant()
    if (!(await can(session, "roster", "edit"))) return forbidden()
    const { shift, warnings } = await StaffShiftsService.create({ tenantId: session.tenant_id, userId: session.sub }, await readBody(req))
    logActivity(session, "added", "Shift", `${shift.user_name}, ${shift.date} ${shift.start}–${shift.end}`, { id: shift.user_id },
      { metadata: { shift_id: shift.id, location_id: shift.location_id, class_id: shift.class_id, status: shift.status, leave_warning: warnings.length > 0 } })
    return NextResponse.json({ shift, warnings }, { status: 201 })
  } catch (e) {
    return rosterErrorResponse(e, "Failed to save the shift")
  }
}
