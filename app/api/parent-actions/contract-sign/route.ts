import { NextRequest, NextResponse } from "next/server"
import { ZodError } from "zod"
import { ContractsService } from "@/app/api/modules/contracts/contracts.service"

// POST /api/parent-actions/contract-sign — PUBLIC (no login): { token, signed_name, agree: true }.
// Simple electronic signature (not a qualified e-signature under ZertES). The token is the
// credential and is used up here, once; contract_signatures keeps name, time, IP and browser.
// Every failure gives the same answer so the endpoint doesn't reveal whether a token exists. No
// activity row: there is no staff user; staff are notified when the last guardian signs.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null
    const result = await ContractsService.signByToken(body, { ip, userAgent: req.headers.get("user-agent") })
    if (result.status === "signed" || result.status === "partially_signed") {
      return NextResponse.json({ ok: true, all_signed: result.status === "signed" })
    }
    return NextResponse.json({ error: "This link is no longer valid." }, { status: 410 })
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Invalid request" }, { status: 400 })
    console.error(e)
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
}
