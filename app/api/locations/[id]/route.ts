import { NextRequest, NextResponse } from "next/server"
import { ZodError } from "zod"
import { LocationService } from "../../modules/locations/location.service"
import { updateLocationSchema } from "../../modules/locations/location.validation"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { can } from "@/lib/permissions/can"

type Params = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const { tenant_id } = await getTenant()
    const { id } = await params
    const location = await LocationService.capacityOf(id, tenant_id)
    if (!location) throw new Error("Location not found")
    return NextResponse.json(location)
  } catch (error) {
    const status = error instanceof Error && error.message === "Unauthorized" ? 401 : 404
    return NextResponse.json({ error: error instanceof Error ? error.message : "Not found" }, { status })
  }
}

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params

    const allowed = await can(session, "settings", "full")
    if (!allowed) return NextResponse.json({ error: "You don't have permission to edit locations" }, { status: 403 })

    const body = updateLocationSchema.parse(await req.json())
    const location = await LocationService.update(id, session.tenant_id, body)
    logActivity(session, "updated", "Location", location.name, { id })
    return NextResponse.json(await LocationService.capacityOf(id, session.tenant_id) ?? location)
  } catch (err) {
    if (err instanceof ZodError) return NextResponse.json({ error: err.issues[0]?.message ?? "Validation error", issues: err.issues }, { status: 400 })
    const status = err instanceof Error && err.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: "Failed to update location" }, { status })
  }
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params

    const allowed = await can(session, "settings", "full")
    if (!allowed) return NextResponse.json({ error: "You don't have permission to delete locations" }, { status: 403 })

    await LocationService.delete(id, session.tenant_id)
    logActivity(session, "deleted", "Location", undefined, { id })
    return new NextResponse(null, { status: 204 })
  } catch (error) {
    const status = error instanceof Error && error.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: "Failed to delete location" }, { status })
  }
}
