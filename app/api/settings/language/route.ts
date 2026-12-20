import { NextRequest, NextResponse } from "next/server"
import { ZodError } from "zod"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { TenantSettingsService } from "@/app/api/modules/tenant_settings/tenant_settings.service"
import { i18nSettingSchema } from "@/lib/locale-settings"

// GET /api/settings/language — the organisation's default language (any logged-in user).
export async function GET() {
  try {
    const session = await getTenant()
    return NextResponse.json(await TenantSettingsService.get(session.tenant_id, "i18n"))
  } catch (e) {
    const status = e instanceof Error && e.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: status === 401 ? "Unauthorized" : "Failed to load the language" }, { status })
  }
}

// PUT /api/settings/language — { default_language }. Needs settings:edit.
export async function PUT(req: NextRequest) {
  try {
    const session = await getTenant()
    if (!(await can(session, "settings", "edit"))) return NextResponse.json({ error: "You don't have permission to change settings" }, { status: 403 })
    const value = i18nSettingSchema.parse(await req.json().catch(() => ({})))
    const saved = await TenantSettingsService.set(session.tenant_id, "i18n", value, session.sub)
    logActivity(session, "updated", "Setting", "Default language", { id: session.tenant_id },
      { action: "settings_changed", metadata: { language: saved.default_language } })
    return NextResponse.json(saved)
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Validation error" }, { status: 400 })
    const status = e instanceof Error && e.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: status === 401 ? "Unauthorized" : "Failed to save the language" }, { status })
  }
}
