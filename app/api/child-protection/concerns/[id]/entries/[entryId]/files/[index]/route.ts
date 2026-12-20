import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { ChildProtectionService } from "@/app/api/modules/child_protection/child_protection.service"
import { childProtectionError } from "../../../../../../_shared"

type Params = { params: Promise<{ id: string; entryId: string; index: string }> }

// One attachment: a 60-second signed URL from the private bucket (D6: logged). Owner + leads only.
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id, entryId, index } = await params
    const i = Number(index)
    if (!Number.isInteger(i) || i < 0) return NextResponse.json({ error: "Not found" }, { status: 404 })
    const url = await ChildProtectionService.attachmentUrl(session, id, entryId, i)
    return NextResponse.json({ url }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    return childProtectionError(e)
  }
}
