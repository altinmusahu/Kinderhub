import { NextRequest, NextResponse } from "next/server"
import { WorkTrackingService } from "../modules/work_tracking/work_tracking.service"
import { createWorkTrackingSchema } from "../modules/work_tracking/work_tracking.validation"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { can } from "@/lib/permissions/can"

export async function GET() {
  try {
    const { tenant_id } = await getTenant()
    const records = await WorkTrackingService.getAll(tenant_id)
    return NextResponse.json(records)
  } catch (error) {
    const status = error instanceof Error && error.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed" }, { status })
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getTenant()
    const body = await req.json()

    const allowed = await can(session, "staff", "edit", body.user_id)
    if (!allowed) return NextResponse.json({ error: "You don't have permission to add a work tracking record for this staff member" }, { status: 403 })

    const parsed = createWorkTrackingSchema.parse({ ...body, tenant_id: session.tenant_id })
    const record = await WorkTrackingService.create(parsed)
    logActivity(session, "added", "Work tracking record", undefined, { id: record.user_id }, { metadata: { work_tracking_id: record.id } })
    return NextResponse.json(record, { status: 201 })
  } catch (error) {
    const status = error instanceof Error && error.message === "Unauthorized" ? 401 : 400
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed" }, { status })
  }
}
