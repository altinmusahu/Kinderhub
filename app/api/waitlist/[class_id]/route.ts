import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { WaitlistService } from "@/app/api/modules/waitlist/waitlist.service"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { enrollmentErrorResponse, entryName, forbidden, readBody } from "@/app/api/enrollment/_shared"

type Params = { params: Promise<{ class_id: string }> }

// The class Waitlist tab: the open enrollment pipeline rows for this class.
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { class_id } = await params
    const allowed = (await can(session, "enrollment", "view")) || (await can(session, "classes", "view", class_id))
    if (!allowed) return forbidden("You don't have permission to view this class's waitlist")
    return NextResponse.json(await WaitlistService.getByClassId(session.tenant_id, class_id))
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to load waitlist")
  }
}

// Adds a child to the pipeline for this class: { kid_id, ...pipeline fields }.
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { class_id } = await params
    if (!(await can(session, "enrollment", "edit"))) return forbidden("You don't have permission to manage the waitlist")
    const body = (await readBody(req)) as Record<string, unknown>
    const entry = await WaitlistService.create(session.tenant_id, { ...body, class_id })
    logActivity(session, "added", "Enquiry", entryName(entry), { id: entry.kid_id },
      { metadata: { enquiry_id: entry.id, stage: entry.stage, class_id } })
    return NextResponse.json(entry, { status: 201 })
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to add to waitlist")
  }
}
