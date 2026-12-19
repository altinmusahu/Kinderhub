import { ZodError } from "zod"
import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { documentCategorySchema } from "@/app/api/modules/documents/documents.validation"
import { DocumentsService } from "../modules/documents/documents.service"
import { can, hasAnyAccess } from "@/lib/permissions/can"

export async function GET() {
  try {
    const session = await getTenant()

    const allowed = await hasAnyAccess(session, "documents")
    if (!allowed) return NextResponse.json({ error: "You don't have permission to view documents" }, { status: 403 })

    const documents = await DocumentsService.getAllForTenant(session.tenant_id)
    return NextResponse.json(documents)
  } catch (error) {
    const status = error instanceof Error && error.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to fetch documents" }, { status })
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getTenant()

    const formData = await req.formData()
    const file = formData.get("file") as File | null
    if (!file) return NextResponse.json({ message: "File is required" }, { status: 400 })

    const kid_id = (formData.get("kid_id") as string | null) || null
    const user_id = (formData.get("user_id") as string | null) || null
    const family_id = (formData.get("family_id") as string | null) || null
    const parent_id = (formData.get("parent_id") as string | null) || null
    const class_id = (formData.get("class_id") as string | null) || null
    const category = documentCategorySchema.parse(formData.get("category") ?? null)

    const allowed = await can(session, "documents", "edit", { kid_id, user_id, family_id, parent_id, class_id })
    if (!allowed) return NextResponse.json({ message: "You don't have permission to upload this document" }, { status: 403 })

    const document = await DocumentsService.upload({ tenant_id: session.tenant_id, file, kid_id, user_id, family_id, parent_id, class_id, category })

    logActivity(session, "added", "Document", file.name, { id: document.id })

    return NextResponse.json(document, { status: 201 })
  } catch (error) {
    if (error instanceof ZodError) return NextResponse.json({ message: error.issues[0]?.message ?? "Invalid input" }, { status: 400 })
    const status = error instanceof Error && error.message === "Unauthorized" ? 401 : 400
    return NextResponse.json({ message: error instanceof Error ? error.message : "Something went wrong" }, { status })
  }
}
