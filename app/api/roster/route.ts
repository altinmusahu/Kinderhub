import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { StaffShiftsService } from "@/app/api/modules/staff_shifts/staff_shifts.service"
import { weekQuerySchema } from "@/app/api/modules/staff_shifts/staff_shifts.validation"
import { RatioService } from "@/app/api/modules/ratio/ratio.service"
import { RatioRepository } from "@/app/api/modules/ratio/ratio.repository"
import { forbidden, rosterErrorResponse } from "./_shared"

// GET /api/roster?location_id=&week=YYYY-MM-DD — one location's week: shifts (incl. cancelled),
// staff with their ratio fields, the location's classes, leave that week and the planned heat strip.
export async function GET(req: NextRequest) {
  try {
    const session = await getTenant()
    if (!(await can(session, "roster", "view"))) return forbidden("You don't have permission to view the roster")
    const q = weekQuerySchema.parse({
      location_id: req.nextUrl.searchParams.get("location_id") ?? undefined,
      week: req.nextUrl.searchParams.get("week") ?? undefined,
    })
    const { monday, shifts } = await StaffShiftsService.listWeek(session.tenant_id, q.location_id, q.week)
    const [staff, classes, leave, heat] = await Promise.all([
      StaffShiftsService.rosterStaff(session.tenant_id, monday),
      RatioRepository.classes(session.tenant_id, { locationId: q.location_id }),
      StaffShiftsService.leaveForWeek(session.tenant_id, monday),
      RatioService.locationWeek(session.tenant_id, q.location_id, monday),
    ])
    return NextResponse.json({
      monday, shifts, staff, leave, heat,
      classes: classes.map((c) => ({ id: c.id, name: c.name })),
      can_edit: await can(session, "roster", "edit"),
    })
  } catch (e) {
    return rosterErrorResponse(e, "Failed to load the roster")
  }
}
