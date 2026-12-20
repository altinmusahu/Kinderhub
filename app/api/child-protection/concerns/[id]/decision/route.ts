import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { ChildProtectionService } from "@/app/api/modules/child_protection/child_protection.service"
import { childProtectionError, readEntryRequest } from "../../../_shared"

type Params = { params: Promise<{ id: string }> }

// Step 3: the decision with its reasoning (needs a recorded consultation first).
// Activity: "Restricted record updated" only (service).
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const { data, files } = await readEntryRequest(req)
    return NextResponse.json(await ChildProtectionService.decide(session, id, data, files), { status: 201 })
  } catch (e) {
    return childProtectionError(e)
  }
}
