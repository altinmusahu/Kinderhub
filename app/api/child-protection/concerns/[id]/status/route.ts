import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { ChildProtectionService } from "@/app/api/modules/child_protection/child_protection.service"
import { childProtectionError } from "../../../_shared"

type Params = { params: Promise<{ id: string }> }

// Close (with the reason) or reopen. Activity: "Restricted record updated" only (service).
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    return NextResponse.json(await ChildProtectionService.setStatus(session, id, await req.json().catch(() => ({}))))
  } catch (e) {
    return childProtectionError(e)
  }
}
