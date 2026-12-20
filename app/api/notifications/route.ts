import { NextRequest, NextResponse } from "next/server"
import { ZodError } from "zod"
import { getTenant } from "@/lib/get-tenant"
import { NotificationsService } from "@/app/api/modules/notifications/notifications.service"
import { listNotificationsQuerySchema } from "@/app/api/modules/notifications/notifications.validation"

// GET /api/notifications?limit=20 — the signed-in user's notifications (own + their role's),
// newest first, with the unread count. No permission resource: everyone sees their own.
export async function GET(req: NextRequest) {
  try {
    const session = await getTenant()
    const { limit } = listNotificationsQuerySchema.parse({ limit: req.nextUrl.searchParams.get("limit") ?? undefined })
    return NextResponse.json(await NotificationsService.listForUser(session.tenant_id, session.sub, limit))
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Validation error" }, { status: 400 })
    const status = e instanceof Error && e.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status })
  }
}
