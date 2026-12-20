import type { NextRequest } from "next/server"
import { logActivity } from "@/lib/log-activity"
import { PayrollService } from "../../modules/payroll/payroll.service"
import { yearSchema } from "../../modules/payroll/payroll.validation"
import { download, payroll } from "../_shared"

export const GET = (req: NextRequest) => payroll("full", async session => {
  const year = yearSchema.parse(req.nextUrl.searchParams.get("year"))
  const csv = await PayrollService.annual(session, year)
  await logActivity(session, "exported", "Payroll export", year, { id: session.tenant_id })
  return download(csv, "text/csv; charset=utf-8", `salary-certificate-data-${year}.csv`)
})
