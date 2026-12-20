import { NextResponse } from "next/server"
import { ZodError } from "zod"
import {
  ShiftBlockedByLeaveError, ShiftConflictError, ShiftInvalidError, ShiftNotFoundError,
} from "@/app/api/modules/staff_shifts/staff_shifts.service"
import { RatioNotFoundError } from "@/app/api/modules/ratio/ratio.service"

// Not a route (no route.ts): error mapping for /api/roster/* and /api/ratio/*.

export function rosterErrorResponse(e: unknown, fallback = "Something went wrong") {
  if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Validation error" }, { status: 400 })
  if (e instanceof ShiftInvalidError) return NextResponse.json({ error: e.message }, { status: 400 })
  if (e instanceof ShiftNotFoundError || e instanceof RatioNotFoundError) return NextResponse.json({ error: e.message }, { status: 404 })
  if (e instanceof ShiftBlockedByLeaveError) return NextResponse.json({ error: e.message, code: "ON_LEAVE", leave: e.leave }, { status: 409 })
  if (e instanceof ShiftConflictError) return NextResponse.json({ error: e.message, code: "OVERLAP" }, { status: 409 })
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

export const forbidden = (message = "You don't have permission to manage the roster") =>
  NextResponse.json({ error: message }, { status: 403 })
