import { NextResponse } from "next/server"
import { UserService } from "@/app/api/modules/user/user.service"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { exportToExcelBuffer, type ExcelColumn } from "@/lib/excel-export"
import type { UserWithWorkTrackingAndDepartment } from "@/app/api/modules/user/user.types"
import { canEditStaffAhv } from "@/lib/permissions/payroll"
import { getMyPermissionLevel } from "@/lib/permissions/can"

type StaffExportRow = UserWithWorkTrackingAndDepartment & { ahv_number?: string | null }

const STAFF_COLUMNS: ExcelColumn<StaffExportRow>[] = [
  { header: "First name", width: 16, value: (s) => s.name },
  { header: "Last name", width: 16, value: (s) => s.lastname },
  { header: "Email", width: 28, value: (s) => s.email },
  { header: "Phone number", width: 18, value: (s) => s.phone_number },
  { header: "Date of birth", width: 14, value: (s) => s.date_of_birth },
  { header: "Position", width: 20, value: (s) => s.position_name ?? "" },
  { header: "Department", width: 20, value: (s) => s.department_name ?? "" },
  { header: "Joined", width: 14, value: (s) => new Date(s.created_at).toLocaleDateString() },
  { header: "Status", width: 12, value: (s) => (s.is_active ? "Active" : "Inactive") },
]

// Only added for an exporter with payroll authority (staff: full).
const AHV_COLUMN: ExcelColumn<StaffExportRow> = { header: "AHV/AVS number", width: 20, value: (s) => s.ahv_number ?? "" }

export async function GET() {
  try {
    const session = await getTenant()
    // Same visibility as the staff directory: none → 403, own_only → only their own row.
    const level = await getMyPermissionLevel(session, "staff")
    if (level === "none") return NextResponse.json({ error: "You don't have permission to export staff" }, { status: 403 })
    const allStaff: StaffExportRow[] = await UserService.getUsersWithWorkTrackingAndDepartment(session.tenant_id)
    const staff = level === "own_only" ? allStaff.filter((s) => s.id === session.sub) : allStaff
    const withPayroll = await canEditStaffAhv(session)
    let rows = staff
    let columns = STAFF_COLUMNS
    if (withPayroll) {
      const ahv = await UserService.getAhvNumbers(session.tenant_id)
      rows = staff.map((s) => ({ ...s, ahv_number: ahv.get(s.id) ?? null }))
      columns = [...STAFF_COLUMNS, AHV_COLUMN]
    }
    const buffer = await exportToExcelBuffer(rows, columns, { sheetName: "Staff", title: "Kinderhub — Staff Directory" })

    logActivity(session, "exported", "Staff", `${staff.length} staff members${withPayroll ? " (incl. AHV/AVS numbers)" : ""}`)

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="staff-export-${new Date().toISOString().split("T")[0]}.xlsx"`,
      },
    })
  } catch (error) {
    const status = error instanceof Error && error.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to export staff" }, { status })
  }
}
