import { logActivity } from "@/lib/log-activity"
import { PayrollService } from "../../modules/payroll/payroll.service"
import { termsInputSchema } from "../../modules/payroll/payroll.validation"
import { json, payroll } from "../_shared"

export const PUT = (req: Request) => payroll("edit", async session => {
  const { user_id, work_id, terms } = termsInputSchema.parse(await req.json())
  await PayrollService.saveTerms(session, user_id, work_id, terms)
  await logActivity(session, "updated", "Payroll terms", undefined, { id: work_id })
  return json({ ok: true })
})
