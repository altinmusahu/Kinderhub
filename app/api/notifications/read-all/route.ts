import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { NotificationsService } from "@/app/api/modules/notifications/notifications.service"

// POST /api/notifications/read-all — mark every notification the user can see as read.
export async function POST() {
  try {
    const session = await getTenant()
    const changed = await NotificationsService.markRead(session.tenant_id, session.sub, null)
    if (changed.length > 0) {
      logActivity(session, "updated", "Notification", undefined, { id: null }, { action: "read_all", metadata: { count: changed.length } })
    }
    return NextResponse.json({ updated: changed.length })
  } catch (e) {
    const status = e instanceof Error && e.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status })
  }
}
