import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { ChildProtectionService } from "@/app/api/modules/child_protection/child_protection.service"
import { childProtectionError } from "../_shared"

// GET  — the concern list: Owner + child-protection leads only (D6: logged).
// POST — report a concern: any staff member. Write-only: the answer is a receipt, never the record.
//        Activity: "Restricted record updated" (service); leads + Owner are notified.

export async function GET(req: NextRequest) {
  try {
    const session = await getTenant()
    const status = req.nextUrl.searchParams.get("status") || undefined
    return NextResponse.json(await ChildProtectionService.list(session, status))
  } catch (e) {
    return childProtectionError(e)
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getTenant()
    const receipt = await ChildProtectionService.submit(session, await req.json().catch(() => ({})))
    return NextResponse.json(receipt, { status: 201 })
  } catch (e) {
    return childProtectionError(e)
  }
}
