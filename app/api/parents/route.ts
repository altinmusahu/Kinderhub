import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { can, hasAnyAccess } from "@/lib/permissions/can"
import { ParentsService } from "@/app/api/modules/parents/parents.service"
import { PARENT_COLUMNS } from "@/app/api/modules/parents/parents.repository"
import { parentIdentifiersSchema, parentLanguageSchema } from "@/app/api/modules/parents/parents.validation"
import { ZodError } from "zod"

export async function GET() {
  try {
    const session = await getTenant()

    const allowed = await hasAnyAccess(session, "families")
    if (!allowed) return NextResponse.json({ error: "You don't have permission to view parents" }, { status: 403 })

    const parents = await ParentsService.getAll(session.tenant_id)
    return NextResponse.json(parents)
  } catch (e) {
    const status = e instanceof Error && e.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status })
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getTenant()
    const body = await req.json()

    const allowed = await can(session, "families", "edit", body.family_id)
    if (!allowed) return NextResponse.json({ error: "You don't have permission to add parents to this family" }, { status: 403 })

    const { personal_number } = parentIdentifiersSchema.parse(body)
    const { preferred_language } = parentLanguageSchema.parse(body)

    // A guardian with legal custody needs a custody file. Whether one exists is derived from
    // custody documents (lib/custody.ts), so the family shows the "missing file" warning until
    // one is uploaded.
    const hasLegalCustody = body.has_legal_custody ?? null

    const { data, error } = await supabaseAdmin
      .from("parents")
      .insert({
        family_id:       body.family_id,
        firstname:       body.firstname,
        lastname:        body.lastname,
        phone_number:    body.phone_number    ?? "",
        personal_number: personal_number ?? null,
        date_of_birth:   body.date_of_birth,
        is_active:       body.is_active       ?? true,
        address:         body.address         ?? "",
        pick_up:         body.pick_up         ?? false,
        tenant_id:       session.tenant_id,
        email:                           body.email             || null,
        work_phone_number:               body.work_phone_number || null,
        has_legal_custody:               hasLegalCustody,
        custody_notes:                   body.custody_notes     || null,
        preferred_language:              preferred_language ?? null,
      })
      .select(PARENT_COLUMNS)
      .single()
    if (error) throw new Error(error.message)
    logActivity(session, "added", "Parent", `${body.firstname} ${body.lastname}`, { id: data.id })
    return NextResponse.json(data, { status: 201 })
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Validation error" }, { status: 400 })
    const status = e instanceof Error && e.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status })
  }
}
