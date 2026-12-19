import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { KidsService } from "@/app/api/modules/kids/kids.service"
import { can } from "@/lib/permissions/can"
import { loadKid } from "@/app/api/children/_shared"

type Params = { params: Promise<{ class_id: string; kid_id: string }> }

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { class_id, kid_id } = await params
    // Parent names of a child in a class the caller can see attendance for (was unchecked).
    if (!(await can(session, "attendance", "view", class_id))) {
      return NextResponse.json({ error: "You don't have permission to view this class" }, { status: 403 })
    }
    const kid = await loadKid(session.tenant_id, kid_id)
    if (!kid || kid.class_id !== class_id) return NextResponse.json({ error: "Child not found in this class" }, { status: 404 })
    const parents = await KidsService.getFamilyParents(kid_id, session.tenant_id)
    return NextResponse.json(parents)
  } catch (error) {
    const status = error instanceof Error && error.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: error instanceof Error ? error.message : "Error" }, { status })
  }
}
