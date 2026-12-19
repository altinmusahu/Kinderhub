import { NextRequest, NextResponse } from "next/server"
import { ZodError } from "zod"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { classHealthAccess } from "@/lib/permissions/kid-access"
import { ClassMenusService } from "@/app/api/modules/class_menus/class_menus.service"
import { menuAllergenQuerySchema } from "@/app/api/modules/class_menus/class_menus.validation"
import { KidHealthService } from "@/app/api/modules/kid_health/kid_health.service"

type Params = { params: Promise<{ id: string }> }

// GET ?date=…&meal_type=… — names of the children affected by this dish's allergen tags.
// Needs menu access AND kid_health view for this class; each child named is access-logged.
// The tags come from the saved cell, never from the request.
export async function GET(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    if (!(await can(session, "curriculum", "view", id))) {
      return NextResponse.json({ error: "You don't have permission to view this class's menus" }, { status: 403 })
    }
    if (!(await classHealthAccess(session, id)).view) {
      return NextResponse.json({ error: "Your role can see how many children are affected, but not who" }, { status: 403 })
    }
    const q = menuAllergenQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams))
    const cell = await ClassMenusService.getCell(session.tenant_id, id, q.date, q.meal_type)
    const kids = cell ? await KidHealthService.getMenuMatchNames({ tenantId: session.tenant_id, userId: session.sub }, id, cell.allergen_categories ?? []) : []
    return NextResponse.json(kids, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Validation error" }, { status: 400 })
    const status = e instanceof Error && e.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status })
  }
}
