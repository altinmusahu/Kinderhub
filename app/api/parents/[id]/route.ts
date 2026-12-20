import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { ParentsRepository } from "@/app/api/modules/parents/parents.repository"
import { can } from "@/lib/permissions/can"
import { parentIdentifiersSchema, parentLanguageSchema } from "@/app/api/modules/parents/parents.validation"
import { ZodError } from "zod"

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const session = await getTenant()

    const existing = await ParentsRepository.findById(id, session.tenant_id)
    if (!existing) return NextResponse.json({ error: "Parent not found" }, { status: 404 })

    const allowed = await can(session, "families", "edit", existing.family_id)
    if (!allowed) return NextResponse.json({ error: "You don't have permission to edit this parent" }, { status: 403 })

    const body = await req.json()
    const { personal_number } = parentIdentifiersSchema.parse(body)
    const { preferred_language } = parentLanguageSchema.parse(body)

    // Only fields the caller sends are written (a narrow call used to reset phone, address,
    // personal number, pick-up and active status to their defaults). "Custody file uploaded" is
    // not a parent field any more: it is derived from custody documents (lib/custody.ts).
    const given = <T,>(value: T | undefined, map: (v: T) => unknown = (v) => v) =>
      value !== undefined ? map(value) : undefined
    const updated = await ParentsRepository.update(id, session.tenant_id, {
      firstname:                       given(body.firstname),
      lastname:                        given(body.lastname),
      phone_number:                    given(body.phone_number, (v) => v ?? ""),
      personal_number:                 personal_number,
      date_of_birth:                   given(body.date_of_birth),
      is_active:                       given(body.is_active),
      address:                         given(body.address, (v) => v ?? ""),
      pick_up:                         given(body.pick_up),
      email:                           given(body.email, (v) => v || null),
      work_phone_number:               given(body.work_phone_number, (v) => v || null),
      has_legal_custody:               given(body.has_legal_custody),
      custody_notes:                   given(body.custody_notes, (v) => v || null),
      preferred_language:              preferred_language,
    } as Parameters<typeof ParentsRepository.update>[2])

    logActivity(session, "updated", "Parent", `${updated.firstname ?? existing.firstname} ${updated.lastname ?? existing.lastname}`, { id })
    return NextResponse.json(updated)
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Validation error" }, { status: 400 })
    const status = e instanceof Error && e.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status })
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const session = await getTenant()

    const existing = await ParentsRepository.findById(id, session.tenant_id)
    if (!existing) return NextResponse.json({ error: "Parent not found" }, { status: 404 })

    const allowed = await can(session, "families", "full", existing.family_id)
    if (!allowed) return NextResponse.json({ error: "You don't have permission to delete this parent" }, { status: 403 })

    await ParentsRepository.delete(id, session.tenant_id)
    logActivity(session, "deleted", "Parent", `${existing.firstname} ${existing.lastname}`, { id })
    return NextResponse.json({ success: true })
  } catch (e) {
    const status = e instanceof Error && e.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status })
  }
}
