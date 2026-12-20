import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { ChildProtectionService } from "@/app/api/modules/child_protection/child_protection.service"
import { childProtectionError } from "../_shared"

// Leads and KESB contacts per location: Owner + child-protection leads only.
export async function GET() {
  try {
    const session = await getTenant()
    return NextResponse.json(await ChildProtectionService.setup(session))
  } catch (e) {
    return childProtectionError(e)
  }
}
