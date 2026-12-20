import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { ChildProtectionService } from "@/app/api/modules/child_protection/child_protection.service"
import { childProtectionError } from "../../_shared"

type Params = { params: Promise<{ id: string }> }

// One concern with its history: Owner + child-protection leads only (D6: logged).
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    return NextResponse.json(await ChildProtectionService.get(session, id))
  } catch (e) {
    return childProtectionError(e)
  }
}
