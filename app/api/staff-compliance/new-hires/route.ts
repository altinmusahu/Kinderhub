import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { exportToExcelBuffer, type ExcelColumn } from "@/lib/excel-export"
import { formatDate } from "@/components/ui/helper"
import { CHECK_STATUS_LABELS, STAFF_CHECK_LABELS } from "@/lib/staff-compliance"
import { StaffComplianceService } from "@/app/api/modules/staff_compliance/staff_compliance.service"
import { newHireQuerySchema } from "@/app/api/modules/staff_compliance/staff_compliance.validation"
import type { NewHireRow } from "@/app/api/modules/staff_compliance/staff_compliance.types"
import { complianceErrorResponse, forbidden } from "../_shared"

const COLUMNS: ExcelColumn<NewHireRow>[] = [
  { header: "Name", width: 24, value: (r) => r.name },
  { header: "Start date", width: 12, value: (r) => formatDate(r.start_date) },
  { header: "Position", width: 20, value: (r) => r.position_name ?? "" },
  { header: "Role", width: 14, value: (r) => r.role_name ?? "" },
  { header: "Overall", width: 13, value: (r) => CHECK_STATUS_LABELS[r.status] },
  {
    header: "Required checks", width: 70,
    value: (r) => r.checks.map((c) => `${STAFF_CHECK_LABELS[c.type]}: ${CHECK_STATUS_LABELS[c.status]}${c.due ? ` (due ${formatDate(c.due)})` : ""}`).join("; "),
  },
]

// GET /api/staff-compliance/new-hires?days=&format=json|xlsx — people whose first work_tracking
// start date is within the window (and future starters) with the status of each required check.
// Statuses and due dates only: never results or notes. Export is logged (sensitive + activity).
export async function GET(req: NextRequest) {
  try {
    const session = await getTenant()
    if (!(await can(session, "staff_checks", "view"))) return forbidden()
    const q = newHireQuerySchema.parse({ days: req.nextUrl.searchParams.get("days") ?? undefined, format: req.nextUrl.searchParams.get("format") ?? undefined })
    const exporting = q.format === "xlsx"
    const report = await StaffComplianceService.newHires({ tenantId: session.tenant_id, userId: session.sub }, { days: q.days, exporting })
    if (!exporting) return NextResponse.json(report)
    const buffer = await exportToExcelBuffer(report.rows, COLUMNS, {
      sheetName: "New hires", title: `Kinderhub — New hires since ${formatDate(report.from)} and their checks`,
    })
    logActivity(session, "exported", "New-hire report", `Since ${formatDate(report.from)}`, { id: session.tenant_id }, { metadata: { days: report.days, rows: report.rows.length } })
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="new-hires-${report.today}.xlsx"`,
      },
    })
  } catch (e) {
    return complianceErrorResponse(e, "Failed to build the report")
  }
}
