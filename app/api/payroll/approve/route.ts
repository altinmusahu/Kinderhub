import { logActivity } from "@/lib/log-activity"
import { PayrollService } from "../../modules/payroll/payroll.service"
import { runRefSchema } from "../../modules/payroll/payroll.validation"
import { json, payroll } from "../_shared"

export const POST = (req: Request) => payroll("full", async session => {
  const ref = runRefSchema.parse(await req.json())
  await PayrollService.approve(session, ref)
  await logActivity(session, "updated", "Payroll run", undefined, { id: ref.run_id }, { action: "approved" })
  return json({ ok: true })
})
