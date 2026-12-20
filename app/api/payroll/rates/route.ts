import { logActivity } from "@/lib/log-activity"
import { PayrollRepository } from "../../modules/payroll/payroll.repository"
import { ratesInputSchema } from "../../modules/payroll/payroll.validation"
import { json, payroll } from "../_shared"

export const PUT = (req: Request) => payroll("full", async session => {
  const { year, rates } = ratesInputSchema.parse(await req.json())
  const row = await PayrollRepository.saveRates(session.tenant_id, session.sub, year, rates)
  await logActivity(session, "updated", "Setting", row.key, { id: row.id })
  return json({ ok: true })
})
