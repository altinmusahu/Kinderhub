import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { ChildProtectionService } from "@/app/api/modules/child_protection/child_protection.service"
import { childProtectionError } from "../_shared"

// Name the child-protection leads (tenant_settings 'child_protection.leads'): the Owner only.
export async function PUT(req: NextRequest) {
  try {
    const session = await getTenant()
    const setup = await ChildProtectionService.setLeads(session, await req.json().catch(() => ({})))
    // No names: the activity says only that the setting changed.
    logActivity(session, "updated", "Setting", "Child protection leads", { id: session.tenant_id })
    return NextResponse.json(setup)
  } catch (e) {
    return childProtectionError(e)
  }
}
