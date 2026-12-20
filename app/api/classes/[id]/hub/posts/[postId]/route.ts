import { NextRequest, NextResponse } from "next/server"
import { ZodError } from "zod"
import { logActivity } from "@/lib/log-activity"
import { getTenant } from "@/lib/get-tenant"
import { ConsentConflict } from "@/app/api/modules/kid_consents/kid_consents.types"
import { ClassHubPostsService } from "@/app/api/modules/class_hub_posts/class_hub_posts.service"
import { updateClassHubPostSchema } from "@/app/api/modules/class_hub_posts/class_hub_posts.validation"
import { can } from "@/lib/permissions/can"

type Params = { params: Promise<{ id: string; postId: string }> }

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id, postId } = await params

    const allowed = await can(session, "hub", "edit", id)
    if (!allowed) return NextResponse.json({ error: "You don't have permission to edit this class's hub" }, { status: 403 })

    const body = await req.json()
    const parsed = updateClassHubPostSchema.parse(body)
    const post = await ClassHubPostsService.update(postId, session.tenant_id, id, session.sub, parsed)
    await logActivity(session, "updated", "Class post", undefined, { id: post.id })
    return NextResponse.json(post)
  } catch (error) {
    if (error instanceof ConsentConflict) return NextResponse.json({ error: error.message }, { status: 409 })
    if (error instanceof ZodError) return NextResponse.json({ error: error.issues[0]?.message ?? "Validation error" }, { status: 400 })
    if (error instanceof Error && error.message === "Unauthorized") return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    // Supabase throws "JSON object requested, multiple (or no) rows returned" when the
    // id/tenant/author combination doesn't match a row — i.e. not this user's post.
    return NextResponse.json({ error: "You can only edit your own posts" }, { status: 403 })
  }
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const session = await getTenant()
    const { id, postId } = await params

    const allowed = await can(session, "hub", "full", id)
    if (!allowed) return NextResponse.json({ error: "You don't have permission to delete posts in this class's hub" }, { status: 403 })

    await ClassHubPostsService.delete(postId, session.tenant_id, id)
    await logActivity(session, "deleted", "Class post", undefined, { id: postId })
    return new NextResponse(null, { status: 204 })
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized") return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to delete post" }, { status: 500 })
  }
}
