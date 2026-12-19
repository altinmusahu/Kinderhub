import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { getMyPermissionLevel } from "@/lib/permissions/can"
import { ownFamilyIds } from "@/lib/permissions/ownership"
import { logActivity } from "@/lib/log-activity"
import { KidsService } from "@/app/api/modules/kids/kids.service"
import { errorResponse } from "../_shared"

// Children CSV rows for Settings → Data & privacy. Never contains health data (allergies,
// medication, medical notes): those are only in the Owner-only health export.
export async function GET() {
  try {
    const session = await getTenant()
    const level = await getMyPermissionLevel(session, "families")
    if (level === "none") return NextResponse.json({ error: "You don't have permission to export children" }, { status: 403 })

    const familyIds = level === "own_only" ? await ownFamilyIds(session) : undefined
    const rows = await KidsService.getExportRows(session.tenant_id, familyIds)
    logActivity(session, "exported", "Child", `${rows.length} children`)
    return NextResponse.json(rows, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    return errorResponse(e, "Export failed")
  }
}
