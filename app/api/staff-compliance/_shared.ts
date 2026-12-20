import { NextResponse } from "next/server"
import { ZodError } from "zod"
import { StaffCheckInvalidError, StaffCheckNotFoundError } from "@/app/api/modules/staff_compliance/staff_compliance.service"

// Not a route (no route.ts): error mapping for /api/staff-compliance/* and /api/users/:id/compliance.

export function complianceErrorResponse(e: unknown, fallback = "Something went wrong") {
  if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Validation error" }, { status: 400 })
  if (e instanceof StaffCheckInvalidError) return NextResponse.json({ error: e.message }, { status: 400 })
  if (e instanceof StaffCheckNotFoundError) return NextResponse.json({ error: e.message }, { status: 404 })
  if (e instanceof Error && e.message === "Unauthorized") return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  console.error(e)
  return NextResponse.json({ error: fallback }, { status: 500 })
}

export async function readBody(req: Request): Promise<unknown> {
  try {
    return await req.json()
  } catch {
    throw new ZodError([{ code: "custom", message: "Invalid request body", path: [], input: undefined }])
  }
}

export const forbidden = (message = "You don't have permission for staff checks") =>
  NextResponse.json({ error: message }, { status: 403 })
