import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { canViewKid } from "@/lib/permissions/kid-access"
import { ActivitiesService } from "@/app/api/modules/activities/activities.service"
import { errorResponse, forbidden, loadKid, notFound } from "../../_shared"

type Params = { params: Promise<{ id: string }> }

// Activity about this child: entries logged against the child (profile, health, pickups, diet —
// health entries never name the allergen or medication) and against its documents.
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    if (!(await canViewKid(session, kid))) return forbidden("You don't have permission to view this child")
    const { data: docs, error } = await supabaseAdmin.from("documents").select("id").eq("tenant_id", session.tenant_id).eq("kid_id", kid.id)
    if (error) throw new Error(error.message)
    const activities = await ActivitiesService.getForEntities(session.tenant_id, [kid.id, ...(docs ?? []).map((d) => d.id)])
    return NextResponse.json(activities)
  } catch (e) {
    return errorResponse(e, "Failed to load activity")
  }
}
