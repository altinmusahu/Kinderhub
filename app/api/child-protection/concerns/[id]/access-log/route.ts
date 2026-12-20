import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { ChildProtectionService } from "@/app/api/modules/child_protection/child_protection.service"
import { childProtectionError } from "../../../_shared"

type Params = { params: Promise<{ id: string }> }

// Who opened this concern and when: Owner + child-protection leads only.
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    return NextResponse.json(await ChildProtectionService.accessLog(session, id))
  } catch (e) {
    return childProtectionError(e)
  }
}
