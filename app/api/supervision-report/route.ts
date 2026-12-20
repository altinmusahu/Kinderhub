import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { SupervisionService } from "@/app/api/modules/supervision/supervision.service"
import { SupervisionNotFoundError } from "@/app/api/modules/supervision/supervision.types"
import { forbidden, rosterErrorResponse } from "@/app/api/roster/_shared"

// GET /api/supervision-report?location_id=&from=YYYY-MM-DD&to=YYYY-MM-DD — report for the supervisory
// authority (roster:view). Staff check statuses only with staff_checks view (logged as an export);
// incident counts only with incidents view. The printable page is /dashboard/staff/supervision.
export async function GET(req: NextRequest) {
  try {
    const session = await getTenant()
    if (!(await can(session, "roster", "view"))) return forbidden("You don't have permission to create supervision reports")
    const sp = req.nextUrl.searchParams
    const [staffChecks, incidents] = await Promise.all([can(session, "staff_checks", "view"), can(session, "incidents", "view")])
    const report = await SupervisionService.report(
      { tenantId: session.tenant_id, userId: session.sub },
      { location_id: sp.get("location_id") ?? "", from: sp.get("from") ?? "", to: sp.get("to") ?? "", lang: sp.get("lang") || undefined },
      { staffChecks, incidents },
    )
    await logActivity(session, "exported", "Supervision report", report.location.name, { id: report.location.id },
      { metadata: { from: report.from, to: report.until, staff: report.staff.length } })
    return NextResponse.json(report, { headers: { "Cache-Control": "private, no-store" } })
  } catch (e) {
    if (e instanceof SupervisionNotFoundError) return NextResponse.json({ error: e.message }, { status: 404 })
    return rosterErrorResponse(e, "Failed to create the supervision report")
  }
}
