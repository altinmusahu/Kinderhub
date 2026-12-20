import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { WaitlistService } from "@/app/api/modules/waitlist/waitlist.service"
import { enrollmentErrorResponse, entryName, forbidden, readBody } from "../_shared"

type Params = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    if (!(await can(session, "enrollment", "view"))) return forbidden("You don't have permission to view enrollment")
    const { id } = await params
    return NextResponse.json(await WaitlistService.get(session.tenant_id, id))
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to load enquiry")
  }
}

// PATCH /api/enrollment/:id — edit fields and/or move the stage (board drag sends { stage }).
// A stage change is conditional on the stage the caller last saw (409 if someone moved it).
export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    if (!(await can(session, "enrollment", "edit"))) return forbidden()
    const { id } = await params
    const { entry, before } = await WaitlistService.update(session.tenant_id, id, await readBody(req))
    const moved = entry.stage !== before.stage
    logActivity(session, "updated", "Enquiry", entryName(entry), { id: entry.kid_id },
      moved
        ? { action: "stage_changed", metadata: { enquiry_id: entry.id, from: before.stage, to: entry.stage } }
        : { metadata: { enquiry_id: entry.id } })
    return NextResponse.json(entry)
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to update enquiry")
  }
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    if (!(await can(session, "enrollment", "full"))) return forbidden("You don't have permission to delete enquiries")
    const { id } = await params
    const entry = await WaitlistService.get(session.tenant_id, id)
    await WaitlistService.delete(id, session.tenant_id)
    logActivity(session, "deleted", "Enquiry", entryName(entry), { id: entry.kid_id }, { metadata: { enquiry_id: id, stage: entry.stage } })
    return NextResponse.json({ success: true })
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to delete enquiry")
  }
}
