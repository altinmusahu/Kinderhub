import { logActivity } from "@/lib/log-activity"
import { PayrollService } from "../../modules/payroll/payroll.service"
import { paymentSchema } from "../../modules/payroll/payroll.validation"
import { download, payroll } from "../_shared"

export const POST = (req: Request) => payroll("full", async session => {
  const input = paymentSchema.parse(await req.json())
  const xml = await PayrollService.payment(session, input)
  await logActivity(session, "exported", "Payroll export", undefined, { id: input.run_id }, { action: "payment_file" })
  return download(xml, "application/xml; charset=utf-8", `pain.001-${input.month}.xml`)
})
