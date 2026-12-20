import type { NextRequest } from "next/server"
import { logActivity } from "@/lib/log-activity"
import { PayrollService } from "../modules/payroll/payroll.service"
import { draftSchema, monthSchema, runRefSchema } from "../modules/payroll/payroll.validation"
import { json, payroll } from "./_shared"

export const GET = (req: NextRequest) => payroll("view", async session =>
  json(await PayrollService.workspace(session, monthSchema.parse(req.nextUrl.searchParams.get("month")))))

export const POST = (req: NextRequest) => payroll("edit", async session => {
  const id = await PayrollService.draft(session, draftSchema.parse(await req.json()))
  await logActivity(session, "added", "Payroll run", undefined, { id })
  return json({ id }, 201)
})

export const DELETE = (req: NextRequest) => payroll("edit", async session => {
  const ref = runRefSchema.parse(await req.json())
  await PayrollService.discard(session, ref)
  await logActivity(session, "deleted", "Payroll run", undefined, { id: ref.run_id })
  return json({ ok: true })
})
