import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { can } from "@/lib/permissions/can"
import { ZodError } from "zod"
import { newPositionSchema } from "@/app/api/modules/work_tracking/work_tracking.validation"

const SELECT = `
  id, position_name, start_date, end_date, department_id, responsible_user_id,
  qualification_level, counts_toward_ratio, employment_percentage,
  department:departments (name)
`

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await getTenant()
    const { id } = await params

    const allowed = await can(session, "staff", "edit", id)
    if (!allowed) return NextResponse.json({ error: "You don't have permission to update this staff member's employment record" }, { status: 403 })

    const body = newPositionSchema.parse(await req.json())

    // Verify user belongs to tenant
    const { data: userCheck } = await supabaseAdmin
      .from("users")
      .select("id")
      .eq("id", id)
      .eq("tenant_id", session.tenant_id)
      .maybeSingle()

    if (!userCheck) return NextResponse.json({ error: "Not found" }, { status: 404 })

    // A department from another tenant would leak across tenants once joined.
    if (body.department_id) {
      const { data: dept } = await supabaseAdmin
        .from("departments").select("id").eq("id", body.department_id).eq("tenant_id", session.tenant_id).maybeSingle()
      if (!dept) return NextResponse.json({ error: "Department not found" }, { status: 400 })
    }

    // Close the current open record (end_date is null) by setting end_date = now
    await supabaseAdmin
      .from("work_tracking")
      .update({ end_date: new Date().toISOString().slice(0, 10) })
      .eq("user_id", id)
      .eq("tenant_id", session.tenant_id)
      .is("end_date", null)

    // Insert new record
    const { data, error } = await supabaseAdmin
      .from("work_tracking")
      .insert({
        tenant_id:     session.tenant_id,
        user_id:       id,
        position_name: body.position_name,
        start_date:    body.start_date,
        department_id: body.department_id,
        end_date:      null,
        qualification_level:   body.qualification_level,
        counts_toward_ratio:   body.counts_toward_ratio,
        employment_percentage: body.employment_percentage,
      })
      .select(SELECT)
      .single()

    if (error) throw new Error(error.message)

    // Resolve the staff member's name for the activity message
    const { data: staffUser } = await supabaseAdmin
      .from("users")
      .select("name, lastname")
      .eq("id", id)
      .single()
    const staffName = staffUser ? `${staffUser.name} ${staffUser.lastname}` : undefined

    logActivity(session, "updated", "Work tracking record", staffName, { id },
      { metadata: { work_tracking_id: data.id, qualification_level: body.qualification_level, counts_toward_ratio: body.counts_toward_ratio } })
    return NextResponse.json(data, { status: 201 })
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Validation error" }, { status: 400 })
    const status = e instanceof Error && e.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status })
  }
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { tenant_id } = await getTenant()
    const { id } = await params

    const { data, error } = await supabaseAdmin
      .from("work_tracking")
      .select(SELECT)
      .eq("user_id", id)
      .eq("tenant_id", tenant_id)
      .order("start_date", { ascending: false })

    if (error) throw new Error(error.message)

    // Verify user belongs to tenant
    const { data: userCheck } = await supabaseAdmin
      .from("users")
      .select("id")
      .eq("id", id)
      .eq("tenant_id", tenant_id)
      .maybeSingle()

    if (!userCheck) return NextResponse.json({ error: "Not found" }, { status: 404 })

    return NextResponse.json(data ?? [])
  } catch (e) {
    const status = e instanceof Error && e.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status })
  }
}
