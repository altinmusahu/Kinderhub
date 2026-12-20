import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { NotificationsService } from "@/app/api/modules/notifications/notifications.service"
import { notificationIdSchema } from "@/app/api/modules/notifications/notifications.validation"

// POST /api/notifications/:id/read — mark one notification read (only one the user can see).
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await getTenant()
    const parsed = notificationIdSchema.safeParse((await params).id)
    if (!parsed.success) return NextResponse.json({ error: "Notification not found" }, { status: 404 })
    const changed = await NotificationsService.markRead(session.tenant_id, session.sub, parsed.data)
    if (changed.length > 0) {
      logActivity(session, "updated", "Notification", undefined, { id: parsed.data }, { action: "read" })
    }
    return NextResponse.json({ updated: changed.length })
  } catch (e) {
    const status = e instanceof Error && e.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status })
  }
}
