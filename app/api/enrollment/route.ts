import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { WaitlistService } from "@/app/api/modules/waitlist/waitlist.service"
import { enrollmentErrorResponse, entryName, forbidden, readBody } from "./_shared"

// GET /api/enrollment?class_id=&stage=&include_closed=1 — the pipeline (waitlists rows) with
// live priority scores and their breakdown.
export async function GET(req: NextRequest) {
  try {
    const session = await getTenant()
    if (!(await can(session, "enrollment", "view"))) return forbidden("You don't have permission to view enrollment")
    const q = req.nextUrl.searchParams
    const filter = {
      class_id: q.get("class_id") || undefined,
      stage: q.get("stage") || undefined,
      include_closed: q.get("include_closed") || undefined,
    }
    return NextResponse.json(await WaitlistService.list(session.tenant_id, filter))
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to load enrollment")
  }
}

// POST /api/enrollment — new enquiry: { kid_id } or { prospect: {...} }, plus pipeline fields.
export async function POST(req: NextRequest) {
  try {
    const session = await getTenant()
    if (!(await can(session, "enrollment", "edit"))) return forbidden()
    const entry = await WaitlistService.create(session.tenant_id, await readBody(req))
    logActivity(session, "added", "Enquiry", entryName(entry), { id: entry.kid_id },
      { metadata: { enquiry_id: entry.id, stage: entry.stage, prospect: entry.kid_status === "prospect" } })
    return NextResponse.json(entry, { status: 201 })
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to create enquiry")
  }
}
