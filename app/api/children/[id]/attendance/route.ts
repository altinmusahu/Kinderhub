import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can, getMyPermissionLevel } from "@/lib/permissions/can"
import { canViewKid } from "@/lib/permissions/kid-access"
import { KidAttendanceService } from "@/app/api/modules/kid_attendance/kid_attendance.service"
import { errorResponse, forbidden, loadKid, notFound } from "../../_shared"

type Params = { params: Promise<{ id: string }> }

// The child's recent attendance (last 60 days with a record). Class-scoped attendance access for
// a child in a class; otherwise any attendance access plus being able to see the child.
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    const allowed = kid.class_id
      ? await can(session, "attendance", "view", kid.class_id)
      : ["view", "edit", "full"].includes(await getMyPermissionLevel(session, "attendance")) && (await canViewKid(session, kid))
    if (!allowed) return forbidden("You don't have permission to view this child's attendance")
    return NextResponse.json(await KidAttendanceService.getForKid(session.tenant_id, kid.id))
  } catch (e) {
    return errorResponse(e, "Failed to load attendance")
  }
}
