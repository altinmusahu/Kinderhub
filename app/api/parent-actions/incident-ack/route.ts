import { NextRequest, NextResponse } from "next/server"
import { ZodError } from "zod"
import { IncidentsService } from "@/app/api/modules/incidents/incidents.service"

// POST /api/parent-actions/incident-ack — PUBLIC (no login): { token, read: true, comment? }.
// The token is the credential; it is used up here, once. Every failure gives the same answer so
// the endpoint doesn't reveal whether a token exists. No activity row: there is no staff user;
// the incident itself records parent_ack_at / _by_parent_id / _comment, the token used_at/IP/UA.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null
    const result = await IncidentsService.acknowledgeByToken(body, { ip, userAgent: req.headers.get("user-agent") })
    if (result.status === "acknowledged") return NextResponse.json({ ok: true })
    return NextResponse.json({ error: "This link is no longer valid." }, { status: 410 })
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Invalid request" }, { status: 400 })
    console.error(e)
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
}
