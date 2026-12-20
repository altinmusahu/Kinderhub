import { NextResponse } from "next/server"
import { ZodError } from "zod"
import { CamtParseError } from "@/lib/billing/camt"
import { DuplicatePeriodError } from "@/app/api/modules/billing/billing.repository"
import { ProgramInUseError, ProgramNameTakenError } from "@/app/api/modules/subsidies/subsidies.repository"
import {
  BillingConflictError, BillingInvalidError, BillingNotFoundError, BillingSetupError,
} from "@/app/api/modules/billing/billing.service"

// Not a route (no route.ts): error mapping for /api/billing/* and the subsidy routes.

export function billingErrorResponse(e: unknown, fallback = "Something went wrong") {
  if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Validation error" }, { status: 400 })
  if (e instanceof BillingInvalidError || e instanceof CamtParseError) return NextResponse.json({ error: e.message }, { status: 400 })
  if (e instanceof BillingSetupError) return NextResponse.json({ error: e.message, code: "SETUP" }, { status: 400 })
  if (e instanceof BillingNotFoundError) return NextResponse.json({ error: e.message }, { status: 404 })
  if (e instanceof BillingConflictError || e instanceof DuplicatePeriodError || e instanceof ProgramInUseError || e instanceof ProgramNameTakenError) return NextResponse.json({ error: e.message }, { status: 409 })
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

export const forbidden = (message = "You don't have permission to manage billing") =>
  NextResponse.json({ error: message }, { status: 403 })
