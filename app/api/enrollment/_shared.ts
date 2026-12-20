import { NextResponse } from "next/server"
import type { SessionPayload } from "@/lib/auth"
import { can } from "@/lib/permissions/can"
import { ZodError } from "zod"
import { EnrollmentBlockedError, EnrollmentNotFoundError } from "@/app/api/modules/class_enrollment/class_enrollment.rules"
import { BookingConflictError, BookingInvalidError } from "@/app/api/modules/kid_bookings/kid_bookings.service"
import { WaitlistConflictError, WaitlistInvalidError, WaitlistNotFoundError } from "@/app/api/modules/waitlist/waitlist.service"
import { ContractConflictError, ContractInvalidError, ContractNotFoundError } from "@/app/api/modules/contracts/contracts.service"

// Not a route (no route.ts): error mapping shared by the enrollment, booking and contract routes.

export function enrollmentErrorResponse(e: unknown, fallback = "Something went wrong") {
  if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Validation error" }, { status: 400 })
  if (e instanceof EnrollmentBlockedError) return NextResponse.json({ error: e.message, code: e.code, details: e.details }, { status: 409 })
  if (e instanceof BookingInvalidError || e instanceof WaitlistInvalidError || e instanceof ContractInvalidError) {
    return NextResponse.json({ error: e.message }, { status: 400 })
  }
  if (e instanceof EnrollmentNotFoundError || e instanceof WaitlistNotFoundError || e instanceof ContractNotFoundError) {
    return NextResponse.json({ error: e.message }, { status: 404 })
  }
  if (e instanceof BookingConflictError || e instanceof WaitlistConflictError || e instanceof ContractConflictError) {
    return NextResponse.json({ error: e.message }, { status: 409 })
  }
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

export const forbidden = (message = "You don't have permission to manage enrollment") =>
  NextResponse.json({ error: message }, { status: 403 })

export const entryName = (e: { firstname?: string | null; lastname?: string | null }) =>
  `${e.firstname ?? ""} ${e.lastname ?? ""}`.trim() || undefined

/**
 * May the caller book this child into this class past its age range? As for enrollment before
 * (classes:edit on the class), or enrollment:full.
 */
export async function canOverrideAgeFor(session: SessionPayload, classId: string | null | undefined): Promise<boolean> {
  if (await can(session, "enrollment", "full")) return true
  return !!classId && (await can(session, "classes", "edit", classId))
}
