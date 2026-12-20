import type { SessionPayload } from "@/lib/auth"
import { SensitiveAccessService } from "../sensitive_access/sensitive_access.service"
import type { SensitiveAction } from "../sensitive_access/sensitive_access.types"

type Context = "salary" | "payroll_terms" | "payroll_run" | "payslip" | "payroll_annual" | "payroll_payment"

export async function auditPayroll(session: SessionPayload, action: SensitiveAction, context: Context, ids: string[]) {
  const userIds = [...new Set(ids)]
  await SensitiveAccessService.record({
    tenantId: session.tenant_id, userId: session.sub, resource: "payroll", action, context,
    subjectType: userIds.length === 1 ? "user" : "tenant",
    subjectId: userIds.length === 1 ? userIds[0] : session.tenant_id, kidIds: [], userIds,
  })
}
