import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { ChildProtectionService } from "@/app/api/modules/child_protection/child_protection.service"
import { childProtectionError } from "../_shared"

// KESB contact per location (tenant_settings 'child_protection.kesb_contacts'): Owner + leads.
export async function PUT(req: NextRequest) {
  try {
    const session = await getTenant()
    const setup = await ChildProtectionService.setKesbContacts(session, await req.json().catch(() => ({})))
    logActivity(session, "updated", "Setting", "KESB contacts", { id: session.tenant_id })
    return NextResponse.json(setup)
  } catch (e) {
    return childProtectionError(e)
  }
}
