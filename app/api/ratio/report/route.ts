import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { exportSheetsToExcelBuffer, type ExcelColumn } from "@/lib/excel-export"
import { formatDate } from "@/components/ui/helper"
import { RatioService } from "@/app/api/modules/ratio/ratio.service"
import type { ReportRow, ReportSummaryRow } from "@/app/api/modules/ratio/ratio.types"
import { forbidden, rosterErrorResponse } from "@/app/api/roster/_shared"

const query = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use YYYY-MM"),
  location_id: z.string().uuid().optional(),
  format: z.enum(["json", "xlsx"]).default("json"),
})

const hours = (min: number) => Math.round((min / 60) * 10) / 10

const SUMMARY: ExcelColumn<ReportSummaryRow>[] = [
  { header: "Class", width: 20, value: (r) => r.class_name },
  { header: "Location", width: 18, value: (r) => r.location_name },
  { header: "Days open", width: 11, value: (r) => r.days_open },
  { header: "Days with breach", width: 16, value: (r) => r.days_with_breach },
  { header: "Open hours", width: 12, value: (r) => hours(r.open_minutes) },
  { header: "Tight hours", width: 12, value: (r) => hours(r.tight_minutes) },
  { header: "Breach hours", width: 13, value: (r) => hours(r.breach_minutes) },
  { header: "Compliant time %", width: 16, value: (r) => r.compliant_percent },
]
const DETAIL: ExcelColumn<ReportRow>[] = [
  { header: "Date", width: 12, value: (r) => formatDate(r.date) },
  { header: "Class", width: 18, value: (r) => r.class_name },
  { header: "Location", width: 16, value: (r) => r.location_name },
  { header: "Based on", width: 12, value: (r) => r.source },
  { header: "Status", width: 10, value: (r) => r.status },
  { header: "Breach min", width: 11, value: (r) => r.breach_minutes },
  { header: "Tight min", width: 10, value: (r) => r.tight_minutes },
  { header: "Worst slot", width: 13, value: (r) => r.worst_time ?? "" },
  { header: "Children", width: 9, value: (r) => r.worst_children ?? "" },
  { header: "Staff needed", width: 12, value: (r) => r.worst_required ?? "" },
  { header: "Staff on floor", width: 13, value: (r) => r.worst_staff ?? "" },
  { header: "Reason", width: 36, value: (r) => r.worst_reason ?? "" },
]

// GET /api/ratio/report?month=YYYY-MM&location_id=&format=json|xlsx — monthly ratio compliance.
// Counts only (no child names). The PDF is the printable page /dashboard/staff/roster/report.
export async function GET(req: NextRequest) {
  try {
    const session = await getTenant()
    if (!(await can(session, "roster", "view"))) return forbidden("You don't have permission to view ratio reports")
    const sp = req.nextUrl.searchParams
    const q = query.parse({ month: sp.get("month") ?? undefined, location_id: sp.get("location_id") || undefined, format: sp.get("format") ?? undefined })
    const report = await RatioService.monthlyReport(session.tenant_id, q.month, { locationId: q.location_id })
    if (q.format === "json") return NextResponse.json(report)
    const buffer = await exportSheetsToExcelBuffer([
      { rows: report.summary, columns: SUMMARY, sheetName: "Summary", title: `Kinderhub — Ratio compliance ${q.month}` },
      { rows: report.rows, columns: DETAIL, sheetName: "Days", title: `Ratio compliance by class and day, ${formatDate(report.from)}–${formatDate(report.to)}` },
    ])
    logActivity(session, "exported", "Ratio report", q.month, { id: session.tenant_id },
      { metadata: { month: q.month, location_id: q.location_id ?? null, rows: report.rows.length } })
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="ratio-compliance-${q.month}.xlsx"`,
      },
    })
  } catch (e) {
    return rosterErrorResponse(e, "Failed to build the report")
  }
}
