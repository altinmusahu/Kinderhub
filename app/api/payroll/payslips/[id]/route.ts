import type { NextRequest } from "next/server"
import { z } from "zod"
import { canViewStaffPay } from "@/lib/permissions/payroll"
import { logActivity } from "@/lib/log-activity"
import { PayrollService } from "../../../modules/payroll/payroll.service"
import { languageSchema } from "../../../modules/payroll/payroll.validation"
import { download, payroll } from "../../_shared"

export const GET = (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => payroll("personal", async session => {
  const id = z.string().uuid().parse((await params).id)
  // No ?lang= → the employee's own language (their preference, else the organisation's default).
  const raw = req.nextUrl.searchParams.get("lang")
  const lang = raw ? languageSchema.parse(raw) : null
  const { pdf, language } = await PayrollService.pdf(session, id, lang, await canViewStaffPay(session))
  await logActivity(session, "exported", "Payslip", undefined, { id })
  return download(pdf, "application/pdf", `payslip-${id}-${language}.pdf`)
})
