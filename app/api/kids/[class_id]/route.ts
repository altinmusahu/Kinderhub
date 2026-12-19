import { getTenant } from "@/lib/get-tenant"
import { NextRequest, NextResponse } from "next/server"
import { KidsService } from "../../modules/kids/kids.service"
import { can } from "@/lib/permissions/can"

type Params = { params: Promise<{ class_id: string }> }

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { class_id } = await params
    // Roster of one class (no health columns). can() also rejects class ids from other tenants.
    if (!(await can(session, "classes", "view", class_id))) {
      return NextResponse.json({ error: "You don't have permission to view this class" }, { status: 403 })
    }
    const department = await KidsService.getKidsByClassId(session.tenant_id, class_id)
    return NextResponse.json(department)
  } catch (error) {
    const status = error instanceof Error && error.message === "Unauthorized" ? 401 : 404
    return NextResponse.json({ error: error instanceof Error ? error.message : "Not found" }, { status })
  }
}