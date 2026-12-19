import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { UserService, withPayVisibility } from "@/app/api/modules/user/user.service"
import { canViewStaffPay } from "@/lib/permissions/payroll"

export async function GET() {
  try {
    const session = await getTenant()
    const users = await UserService.getUsersWithWorkTrackingAndDepartment(session.tenant_id)
    const seeAllPay = await canViewStaffPay(session)
    return NextResponse.json(users.map((u) => withPayVisibility(u, seeAllPay || u.id === session.sub)))
  } catch (e) {
    const status = e instanceof Error && e.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status })
  }
}
