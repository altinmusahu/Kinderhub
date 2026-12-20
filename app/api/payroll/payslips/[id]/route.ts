import type { NextRequest } from "next/server"
import { z } from "zod"
import { canViewStaffPay } from "@/lib/permissions/payroll"
import { logActivity } from "@/lib/log-activity"
import { PayrollService } from "../../../modules/payroll/payroll.service"
import { languageSchema } from "../../../modules/payroll/payroll.validation"
import { download, payroll } from "../../_shared"

export const GET = (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => payroll("personal", async session => {
  const id = z.string().uuid().parse((await params).id)
  const lang = languageSchema.parse(req.nextUrl.searchParams.get("lang") ?? "de")
  const pdf = await PayrollService.pdf(session, id, lang, await canViewStaffPay(session))
  await logActivity(session, "exported", "Payslip", undefined, { id })
  return download(pdf, "application/pdf", `payslip-${id}-${lang}.pdf`)
})
