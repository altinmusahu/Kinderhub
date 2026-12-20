import { NextResponse } from "next/server"
import { ZodError } from "zod"
import {
  IncidentConflictError, IncidentForbiddenError, IncidentInvalidError, IncidentNotFoundError,
} from "@/app/api/modules/incidents/incidents.service"

// Not a route (no route.ts): helpers shared by /api/classes/[id]/incidents/*.

export function incidentErrorResponse(e: unknown, fallback = "Something went wrong") {
  if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Validation error" }, { status: 400 })
  if (e instanceof IncidentInvalidError) return NextResponse.json({ error: e.message }, { status: 400 })
  if (e instanceof IncidentForbiddenError) return NextResponse.json({ error: e.message }, { status: 403 })
  if (e instanceof IncidentNotFoundError) return NextResponse.json({ error: e.message }, { status: 404 })
  if (e instanceof IncidentConflictError) return NextResponse.json({ error: e.message }, { status: 409 })
  if (e instanceof Error && e.message === "Unauthorized") return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  console.error(e)
  return NextResponse.json({ error: fallback }, { status: 500 })
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json()
  } catch {
    throw new IncidentInvalidError("Invalid request body")
  }
}
