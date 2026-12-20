import type { NextRequest } from "next/server"
import { PayrollService } from "../../modules/payroll/payroll.service"
import { yearSchema } from "../../modules/payroll/payroll.validation"
import { json, payroll } from "../_shared"

export const GET = (req: NextRequest) => payroll("personal", async session =>
  json(await PayrollService.personal(session, yearSchema.parse(req.nextUrl.searchParams.get("year")))))
