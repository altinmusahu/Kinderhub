import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { TenantSettingsService } from "@/app/api/modules/tenant_settings/tenant_settings.service"
import { ratioRulesSchema } from "@/app/api/modules/ratio/ratio.validation"
import { RatioService } from "@/app/api/modules/ratio/ratio.service"
import { forbidden, readBody, rosterErrorResponse } from "@/app/api/roster/_shared"

// GET /api/ratio/rules — the tenant's ratio rules (defaults filled in).
export async function GET() {
  try {
    const session = await getTenant()
    if (!(await can(session, "roster", "view"))) return forbidden("You don't have permission to view the ratio rules")
    return NextResponse.json(await RatioService.rules(session.tenant_id))
  } catch (e) {
    return rosterErrorResponse(e, "Failed to load the ratio rules")
  }
}

// PUT /api/ratio/rules — the whole rules object. Needs roster:edit and settings:edit.
export async function PUT(req: NextRequest) {
  try {
    const session = await getTenant()
    if (!(await can(session, "roster", "edit")) || !(await can(session, "settings", "edit"))) {
      return forbidden("Changing the ratio rules needs Roster and Settings edit access")
    }
    const rules = ratioRulesSchema.parse(await readBody(req))
    const saved = await TenantSettingsService.set(session.tenant_id, "ratio.rules", rules, session.sub)
    logActivity(session, "updated", "Setting", "Ratio rules", { id: session.tenant_id },
      { action: "settings_changed", metadata: { keys: "ratio.rules", bands: rules.bands.length, location_overrides: rules.location_overrides.length } })
    return NextResponse.json(saved)
  } catch (e) {
    return rosterErrorResponse(e, "Failed to save the ratio rules")
  }
}
