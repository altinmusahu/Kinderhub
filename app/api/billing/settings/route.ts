import { NextResponse } from "next/server"
import { z } from "zod"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { TenantSettingsService } from "@/app/api/modules/tenant_settings/tenant_settings.service"
import { billingContext } from "@/app/api/modules/billing/billing.service"
import { billingErrorResponse, forbidden, readBody } from "../_shared"

// GET /api/billing/settings — billing, billing.rules, billing.dunning + the resolved creditor/currency.
export async function GET() {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "view"))) return forbidden("You don't have permission to view billing")
    const ctx = await billingContext(session.tenant_id)
    return NextResponse.json({
      billing: ctx.settings, rules: ctx.rules, dunning: ctx.dunning,
      resolved: { creditor: ctx.creditor, currency: ctx.currency, creditor_from_legal: !ctx.settings.creditor },
      currencies: ctx.currencies,
    })
  } catch (e) {
    return billingErrorResponse(e, "Failed to load billing settings")
  }
}

const putSchema = z.object({ billing: z.unknown().optional(), rules: z.unknown().optional(), dunning: z.unknown().optional() }).strict()

// PUT /api/billing/settings { billing?, rules?, dunning? } — each validated by its tenant_settings schema.
export async function PUT(req: Request) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "full"))) return forbidden("Only billing managers can change billing settings")
    const body = putSchema.parse(await readBody(req))
    const changed: string[] = []
    if (body.billing !== undefined) { await TenantSettingsService.set(session.tenant_id, "billing", body.billing as never, session.sub); changed.push("billing") }
    if (body.rules !== undefined) { await TenantSettingsService.set(session.tenant_id, "billing.rules", body.rules as never, session.sub); changed.push("billing.rules") }
    if (body.dunning !== undefined) { await TenantSettingsService.set(session.tenant_id, "billing.dunning", body.dunning as never, session.sub); changed.push("billing.dunning") }
    logActivity(session, "updated", "Setting", "Billing settings", { id: null }, { metadata: { keys: changed.join(",") } })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return billingErrorResponse(e, "Failed to save billing settings")
  }
}
