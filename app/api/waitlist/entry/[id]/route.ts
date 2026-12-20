import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { WaitlistService } from "@/app/api/modules/waitlist/waitlist.service"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { enrollmentErrorResponse, entryName, forbidden } from "@/app/api/enrollment/_shared"

type Params = { params: Promise<{ id: string }> }

// Kept for existing callers; same as DELETE /api/enrollment/:id.
export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const entry = await WaitlistService.get(session.tenant_id, id)
    const allowed = (await can(session, "enrollment", "full"))
      || (!!entry.class_id && (await can(session, "classes", "full", entry.class_id)))
    if (!allowed) return forbidden("You don't have permission to delete waitlist entries")
    await WaitlistService.delete(id, session.tenant_id)
    logActivity(session, "deleted", "Enquiry", entryName(entry), { id: entry.kid_id }, { metadata: { enquiry_id: id, stage: entry.stage } })
    return NextResponse.json({ success: true })
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to delete waitlist entry")
  }
}
