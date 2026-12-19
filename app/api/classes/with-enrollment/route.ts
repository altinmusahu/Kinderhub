import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { can, getMyPermissionLevel } from "@/lib/permissions/can"

export async function GET() {
  try {
    const session = await getTenant()
    const { tenant_id } = session

    const { data: classes, error: classErr } = await supabaseAdmin
      .from("classes")
      .select(`
        id, name, min_age_months, max_age_months, starts_at, capacity,
        locations ( name ),
        lead:users!classes_lead_user_id_fkey ( name, lastname )
      `)
      .eq("tenant_id", tenant_id)
      .order("name", { ascending: true })

    if (classErr) throw new Error(classErr.message)

    const { data: kids, error: kidsErr } = await supabaseAdmin
      .from("kids")
      .select("class_id")
      .eq("tenant_id", tenant_id)
      .not("class_id", "is", null)

    if (kidsErr) throw new Error(kidsErr.message)

    const enrolledByClass: Record<string, number> = {}
    for (const kid of kids ?? []) {
      if (kid.class_id) enrolledByClass[kid.class_id] = (enrolledByClass[kid.class_id] ?? 0) + 1
    }

    // Whether the caller may enroll into each class (PUT /api/kids/:classId/kids/:kidId needs
    // classes:edit, which also authorizes an age-range override). Only own_only needs a per-class check.
    const level = await getMyPermissionLevel(session, "classes")
    const canEnroll: Record<string, boolean> = {}
    for (const c of classes ?? []) {
      canEnroll[c.id] = level === "own_only" ? await can(session, "classes", "edit", c.id) : level === "edit" || level === "full"
    }

    const result = (classes ?? []).map(c => ({
      id:              c.id,
      name:            c.name,
      min_age_months:  c.min_age_months ?? null,
      max_age_months:  c.max_age_months ?? null,
      starts_at:       c.starts_at ?? null,
      capacity:        c.capacity,
      enrolled:        enrolledByClass[c.id] ?? 0,
      can_enroll:      canEnroll[c.id] ?? false,
      // lead_name:     c.lead ? `${c.lead.name} ${c.lead.lastname}` : null,
      // location_name: c.locations?.name ?? null,
    }))

    return NextResponse.json(result)
  } catch (e) {
    const status = e instanceof Error && e.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status })
  }
}
