import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { RatioService } from "@/app/api/modules/ratio/ratio.service"
import { forbidden, rosterErrorResponse } from "@/app/api/roster/_shared"

type Params = { params: Promise<{ id: string }> }

const query = z.object({
  date: z.string().date("Use a valid date").optional(),
  mode: z.enum(["planned", "actual", "live"]).optional(),
})

// GET /api/classes/:id/ratio?date=&mode= — 30-minute ratio slots for one class day. Today
// defaults to live (check-ins so far, bookings after). Counts only: no child names.
export async function GET(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    if (!(await can(session, "classes", "view", id))) return forbidden("You don't have permission to view this class")
    const q = query.parse({ date: req.nextUrl.searchParams.get("date") ?? undefined, mode: req.nextUrl.searchParams.get("mode") ?? undefined })
    const day = await RatioService.classDay(session.tenant_id, id, q)
    if (!day) return NextResponse.json({ closed: true })
    return NextResponse.json({
      ...day,
      slots: day.slots.map(countsOnly),
      current: day.current ? countsOnly(day.current) : null,
      summary: { ...day.summary, worst: day.summary.worst ? countsOnly(day.summary.worst) : null },
    })
  } catch (e) {
    return rosterErrorResponse(e, "Failed to load the ratio")
  }
}

/** Slot without child ids: the card only needs counts. */
function countsOnly<T extends { kid_ids: string[] }>({ kid_ids: _kids, ...slot }: T): Omit<T, "kid_ids"> {
  void _kids
  return slot
}
