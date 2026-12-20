import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { ChildProtectionService } from "@/app/api/modules/child_protection/child_protection.service"
import { childProtectionError } from "../_shared"

// The children the "Report a concern" form offers (any staff member): name and class only.
export async function GET() {
  try {
    const session = await getTenant()
    return NextResponse.json(await ChildProtectionService.reportableChildren(session))
  } catch (e) {
    return childProtectionError(e)
  }
}
