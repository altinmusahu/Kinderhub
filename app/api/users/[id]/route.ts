import { NextRequest, NextResponse } from "next/server"
import { UserService, userByIdWithAhvVisibility } from "@/app/api/modules/user/user.service"
import { auditPayroll } from "@/app/api/modules/payroll/payroll.audit"
import { SalaryTrackingService } from "@/app/api/modules/salary_tracking/salary_tracking.service"
import { updateUserSchema } from "@/app/api/modules/user/user.validation"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { can } from "@/lib/permissions/can"
import { canEditStaffAhv, canViewStaffAhv, canViewStaffPay } from "@/lib/permissions/payroll"
import { isMaskedValue } from "@/lib/identifiers"
import { ZodError } from "zod"

type Params = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const user = await UserService.getById(id, session.tenant_id)
    const visible = userByIdWithAhvVisibility(user, await canViewStaffAhv(session, id))
    if (await canViewStaffPay(session, id)) {
      visible.salary = await SalaryTrackingService.getActiveByUser(id)
      if (visible.salary) await auditPayroll(session, "view", "salary", [id])
    }
    return NextResponse.json(visible)
  } catch (error) {
    const status = error instanceof Error && error.message === "Unauthorized" ? 401 : 404
    return NextResponse.json({ error: error instanceof Error ? error.message : "Not found" }, { status })
  }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const body = updateUserSchema.parse(await request.json())

    // Profile fields need staff edit on this person (own_only = themselves). A role change alone
    // is governed by settings:full below, so it doesn't also need staff edit.
    const touchesProfile = Object.keys(body).some((k) => k !== "role_id")
    if (touchesProfile && !(await can(session, "staff", "edit", id))) {
      return NextResponse.json({ error: "You don't have permission to edit this staff member" }, { status: 403 })
    }

    // The AHV/AVS number is payroll data: only someone with payroll authority may set it, and a
    // masked value echoed back by a form must never overwrite the real one.
    if (body.personal_number !== undefined) {
      if (isMaskedValue(body.personal_number)) delete body.personal_number
      else if (!(await canEditStaffAhv(session))) {
        return NextResponse.json({ error: "You don't have permission to change this staff member's AHV/AVS number" }, { status: 403 })
      }
    }

    if (body.role_id !== undefined) {
      const allowed = await can(session, "settings", "full")
      if (!allowed) return NextResponse.json({ error: "You don't have permission to change this staff member's role" }, { status: 403 })
    }

    const user = await UserService.update(id, session.tenant_id, body)
    logActivity(session, "updated", "Staff", `${user.name} ${user.lastname}`, { id })
    return NextResponse.json(user)
  } catch (err) {
    if (err instanceof ZodError) return NextResponse.json({ error: err.issues }, { status: 400 })
    const status = err instanceof Error && err.message === "Unauthorized" ? 401
      : err instanceof Error && err.message === "User not found" ? 404 : 500
    return NextResponse.json({ error: "Failed to update user" }, { status })
  }
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params

    // Deleting a staff member removes their login too: full staff access only, never yourself.
    const allowed = await can(session, "staff", "full", id)
    if (!allowed) return NextResponse.json({ error: "You don't have permission to delete this staff member" }, { status: 403 })
    if (id === session.sub) return NextResponse.json({ error: "You can't delete your own account" }, { status: 400 })

    const existing = await UserService.getById(id, session.tenant_id)
    await UserService.delete(id, session.tenant_id)
    logActivity(session, "deleted", "Staff", `${existing.user.name} ${existing.user.lastname}`, { id })
    return new NextResponse(null, { status: 204 })
  } catch (error) {
    const status = error instanceof Error && error.message === "Unauthorized" ? 401
      : error instanceof Error && error.message === "User not found" ? 404 : 500
    return NextResponse.json({ error: "Failed to delete user" }, { status })
  }
}
