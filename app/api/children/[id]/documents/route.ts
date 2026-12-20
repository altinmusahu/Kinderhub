import { NextRequest, NextResponse } from "next/server"
import { documentCategorySchema } from "@/app/api/modules/documents/documents.validation"
import { getTenant } from "@/lib/get-tenant"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { errorResponse, forbidden, loadKid, notFound } from "../../_shared"

type Params = { params: Promise<{ id: string }> }

const SIGNED_URL_TTL = 60 * 60 // 1 hour
const MAX_BYTES = 20 * 1024 * 1024

function toStoragePath(fileUrl: string): string {
  if (!fileUrl.startsWith("http")) return fileUrl
  const match = fileUrl.match(/\/(?:sign|public)\/documents\/([^?]+)/)
  return match ? match[1] : fileUrl
}

// Documents attached to this child (documents.kid_id), tenant-scoped, private bucket + signed URLs.
export async function GET(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    if (!(await can(session, "documents", "view", { kid_id: kid.id }))) return forbidden("You don't have permission to view this child's documents")

    const category = documentCategorySchema.parse(req.nextUrl.searchParams.get("category"))
    let query = supabaseAdmin
      .from("documents")
      .select("id, file_url, created_at, category")
      .eq("tenant_id", session.tenant_id)
      .eq("kid_id", kid.id)
    if (category) query = query.eq("category", category)
    const { data, error } = await query.order("created_at", { ascending: false })
    if (error) throw new Error(error.message)
    if (!data?.length) return NextResponse.json([])

    const paths = data.map((d) => toStoragePath(d.file_url))
    const { data: signed, error: signError } = await supabaseAdmin.storage.from("documents").createSignedUrls(paths, SIGNED_URL_TTL)
    if (signError) throw new Error(signError.message)
    return NextResponse.json(data.map((d, i) => ({ id: d.id, category: d.category, file_url: signed?.[i]?.signedUrl ?? null, storage_path: paths[i], created_at: d.created_at })))
  } catch (e) {
    return errorResponse(e, "Failed to load documents")
  }
}

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    if (!(await can(session, "documents", "edit", { kid_id: kid.id }))) return forbidden("You don't have permission to upload documents for this child")

    const form = await req.formData()
    const category = documentCategorySchema.parse(form.get("category"))
    const file = form.get("file")
    if (!(file instanceof File)) return NextResponse.json({ error: "No file provided" }, { status: 400 })
    if (file.size > MAX_BYTES) return NextResponse.json({ error: "Files must be 20 MB or smaller" }, { status: 400 })

    const storagePath = `${kid.id}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`
    const { error: uploadError } = await supabaseAdmin.storage.from("documents").upload(storagePath, file, { contentType: file.type, upsert: false })
    if (uploadError) throw new Error(uploadError.message)

    const { data, error } = await supabaseAdmin
      .from("documents")
      .insert({ category, file_url: storagePath, kid_id: kid.id, user_id: null, family_id: null, tenant_id: session.tenant_id })
      .select("id, created_at")
      .single()
    if (error) {
      await supabaseAdmin.storage.from("documents").remove([storagePath])
      throw new Error(error.message)
    }
    const { data: signed } = await supabaseAdmin.storage.from("documents").createSignedUrl(storagePath, SIGNED_URL_TTL)
    await logActivity(session, "added", "Document", file.name, { id: data.id })
    return NextResponse.json({ id: data.id, file_url: signed?.signedUrl ?? null, storage_path: storagePath, created_at: data.created_at }, { status: 201 })
  } catch (e) {
    return errorResponse(e, "Upload failed")
  }
}

export async function DELETE(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id } = await params
    const kid = await loadKid(session.tenant_id, id)
    if (!kid) return notFound()
    if (!(await can(session, "documents", "full", { kid_id: kid.id }))) return forbidden("You don't have permission to delete this child's documents")

    const body = await req.json().catch(() => ({}))
    const documentId = typeof body?.documentId === "string" ? body.documentId : ""
    if (!documentId) return NextResponse.json({ error: "documentId is required" }, { status: 400 })

    // The storage path comes from the row, never from the request.
    const { data: doc, error: findError } = await supabaseAdmin
      .from("documents").select("id, file_url")
      .eq("id", documentId).eq("kid_id", kid.id).eq("tenant_id", session.tenant_id).maybeSingle()
    if (findError) throw new Error(findError.message)
    if (!doc) return NextResponse.json({ error: "Document not found" }, { status: 404 })

    const storagePath = toStoragePath(doc.file_url)
    const { error } = await supabaseAdmin.from("documents").delete().eq("id", doc.id).eq("tenant_id", session.tenant_id)
    if (error?.code === "23503") return NextResponse.json({ error: "This document is linked to a record and cannot be deleted." }, { status: 409 })
    if (error) throw new Error(error.message)
    await supabaseAdmin.storage.from("documents").remove([storagePath])
    await logActivity(session, "deleted", "Document", storagePath.split("/").pop(), { id: doc.id })
    return new NextResponse(null, { status: 204 })
  } catch (e) {
    return errorResponse(e, "Failed to delete")
  }
}
