import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { TenantSettingsService } from "@/app/api/modules/tenant_settings/tenant_settings.service"
import { TENANT_SETTINGS } from "@/app/api/modules/tenant_settings/tenant_settings.validation"
import { enrollmentErrorResponse, forbidden, readBody } from "../_shared"

const bodySchema = z
  .object({
    priority_weights: TENANT_SETTINGS["enrollment.priority_weights"].schema.optional(),
    day_units: TENANT_SETTINGS["booking.day_units"].schema.optional(),
  })
  .refine((v) => v.priority_weights || v.day_units, "Nothing to update")

// GET /api/enrollment/settings — priority weights + booking day units (defaults filled in).
export async function GET() {
  try {
    const session = await getTenant()
    if (!(await can(session, "enrollment", "view"))) return forbidden("You don't have permission to view enrollment")
    const [priority_weights, day_units] = await Promise.all([
      TenantSettingsService.get(session.tenant_id, "enrollment.priority_weights"),
      TenantSettingsService.get(session.tenant_id, "booking.day_units"),
    ])
    return NextResponse.json({ priority_weights, day_units })
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to load settings")
  }
}

// PUT /api/enrollment/settings — { priority_weights?, day_units? }. Needs settings:edit.
export async function PUT(req: NextRequest) {
  try {
    const session = await getTenant()
    if (!(await can(session, "settings", "edit"))) return forbidden("You don't have permission to change settings")
    const body = bodySchema.parse(await readBody(req))
    const out: Record<string, unknown> = {}
    if (body.priority_weights) {
      out.priority_weights = await TenantSettingsService.set(session.tenant_id, "enrollment.priority_weights", body.priority_weights, session.sub)
    }
    if (body.day_units) {
      out.day_units = await TenantSettingsService.set(session.tenant_id, "booking.day_units", body.day_units, session.sub)
    }
    logActivity(session, "updated", "Setting", "Enrollment settings", { id: session.tenant_id },
      { action: "settings_changed", metadata: { keys: Object.keys(out).join(",") } })
    return NextResponse.json(out)
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to save settings")
  }
}
