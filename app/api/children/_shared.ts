import { ConsentConflict } from "@/app/api/modules/kid_consents/kid_consents.types"
import { NextResponse } from "next/server"
import { ZodError } from "zod"
import { supabaseAdmin } from "@/lib/supabase-admin"
import type { KidRef } from "@/lib/permissions/kid-access"
import { HealthConflictError, HealthNotFoundError } from "@/app/api/modules/kid_health/kid_health.service"
import { CareInvalidError, CareNotFoundError, PickupNotAllowedError } from "@/app/api/modules/kid_care/kid_care.service"

// Not a route (no route.ts): helpers shared by /api/children/[id]/*.

export type LoadedKid = KidRef & { firstname: string; lastname: string }

/** The child, only if it belongs to the caller's tenant. */
export async function loadKid(tenantId: string, id: string): Promise<LoadedKid | null> {
  const { data, error } = await supabaseAdmin
    .from("kids")
    .select("id, family_id, class_id, firstname, lastname")
    .eq("id", id)
    .eq("tenant_id", tenantId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data
}

export const kidName = (k: LoadedKid) => `${k.firstname} ${k.lastname}`.trim()
export const notFound = () => NextResponse.json({ error: "Child not found" }, { status: 404 })
export const forbidden = (message: string) => NextResponse.json({ error: message }, { status: 403 })

export function errorResponse(e: unknown, fallback = "Something went wrong") {
  if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Validation error" }, { status: 400 })
  if (e instanceof HealthNotFoundError || e instanceof CareNotFoundError) return NextResponse.json({ error: e.message }, { status: 404 })
  if (e instanceof ConsentConflict || e instanceof HealthConflictError || e instanceof PickupNotAllowedError) return NextResponse.json({ error: e.message }, { status: 409 })
  if (e instanceof CareInvalidError) return NextResponse.json({ error: e.message }, { status: 400 })
  if (e instanceof Error && e.message === "Unauthorized") return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  console.error(e)
  return NextResponse.json({ error: fallback }, { status: 500 })
}

/** Reads a JSON body, turning malformed JSON into a 400 rather than a 500. */
export async function jsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json()
  } catch {
    throw new ZodError([{ code: "custom", message: "Invalid request body", path: [], input: undefined }])
  }
}
