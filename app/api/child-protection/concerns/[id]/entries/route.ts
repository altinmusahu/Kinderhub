import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { ChildProtectionService } from "@/app/api/modules/child_protection/child_protection.service"
import { childProtectionError, readEntryRequest } from "../../../_shared"

type Params = { params: Promise<{ id: string }> }

// Append a note, a consultation or a meeting with the parents (JSON, or multipart "data" + "files").
// Activity: "Restricted record updated" only (service).
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const { data, files } = await readEntryRequest(req)
    return NextResponse.json(await ChildProtectionService.addEntry(session, id, data, files), { status: 201 })
  } catch (e) {
    return childProtectionError(e)
  }
}
