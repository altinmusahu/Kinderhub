import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { TenantSettingsService } from "@/app/api/modules/tenant_settings/tenant_settings.service"
import { complianceRulesSchema } from "@/app/api/modules/staff_compliance/staff_compliance.validation"
import { StaffComplianceRepository } from "@/app/api/modules/staff_compliance/staff_compliance.repository"
import { complianceErrorResponse, forbidden, readBody } from "../_shared"

// GET /api/staff-compliance/rules — mandatory types (all / per role), renewal intervals, windows; plus the roles.
export async function GET() {
  try {
    const session = await getTenant()
    if (!(await can(session, "staff_checks", "view"))) return forbidden()
    const [rules, roles] = await Promise.all([
      TenantSettingsService.get(session.tenant_id, "compliance.rules"),
      StaffComplianceRepository.roles(session.tenant_id),
    ])
    return NextResponse.json({ rules, roles })
  } catch (e) {
    return complianceErrorResponse(e, "Failed to load the rules")
  }
}

// PUT — the whole rules object. Needs staff_checks:edit and settings:edit.
export async function PUT(req: NextRequest) {
  try {
    const session = await getTenant()
    if (!(await can(session, "staff_checks", "edit")) || !(await can(session, "settings", "edit"))) {
      return forbidden("Changing the check rules needs Staff checks and Settings edit access")
    }
    const rules = complianceRulesSchema.parse(await readBody(req))
    const roleIds = new Set((await StaffComplianceRepository.roles(session.tenant_id)).map((r) => r.id))
    if (rules.required_by_role.some((r) => !roleIds.has(r.role_id))) return NextResponse.json({ error: "Unknown role" }, { status: 400 })
    const saved = await TenantSettingsService.set(session.tenant_id, "compliance.rules", rules, session.sub)
    logActivity(session, "updated", "Setting", "Staff check rules", { id: session.tenant_id },
      { action: "settings_changed", metadata: { keys: "compliance.rules", required_for_all: rules.required_for_all.length, role_rules: rules.required_by_role.length } })
    return NextResponse.json(saved)
  } catch (e) {
    return complianceErrorResponse(e, "Failed to save the rules")
  }
}
