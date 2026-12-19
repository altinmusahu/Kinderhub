import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { isOwner } from "@/lib/permissions/kid-access"
import { logActivity } from "@/lib/log-activity"
import { toCsv } from "@/lib/csv"
import { KidHealthService } from "@/app/api/modules/kid_health/kid_health.service"
import { errorResponse } from "../_shared"

// Owner only. Logs one sensitive_data_access_log 'export' row listing every child included (written before
// the file is returned — if logging fails, no file).
export async function GET() {
  try {
    const session = await getTenant()
    if (!(await isOwner(session))) return NextResponse.json({ error: "Only the Owner can export health data" }, { status: 403 })

    const rows = await KidHealthService.exportAll({ tenantId: session.tenant_id, userId: session.sub })
    logActivity(session, "exported", "Health record", `${new Set(rows.map((r) => r.child)).size} children`)
    const csv = toCsv(rows, [
      ["Child", (r) => r.child], ["Date of birth", (r) => r.date_of_birth ?? ""], ["Class", (r) => r.class ?? ""],
      ["Record", (r) => r.record], ["Title", (r) => r.title], ["Category / type", (r) => r.category],
      ["Severity", (r) => r.severity], ["Details", (r) => r.details],
    ])
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="health-data-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "no-store",
      },
    })
  } catch (e) {
    return errorResponse(e, "Export failed")
  }
}
