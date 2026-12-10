import { NextRequest, NextResponse } from "next/server"
import { ZodError, z } from "zod"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { isAssistantEnabled } from "@/lib/assistant/config"
import { feedbackSchema } from "@/app/api/modules/ai_assistant/ai_assistant.validation"
import { AiAssistantService, AssistantNotFoundError } from "@/app/api/modules/ai_assistant/ai_assistant.service"

type Params = { params: Promise<{ id: string }> }

export async function PATCH(req: NextRequest, { params }: Params) {
  if (!isAssistantEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 })
  try {
    const session = await getTenant()
    const { id } = await params
    if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Message not found" }, { status: 404 })

    const input = feedbackSchema.parse(await req.json())
    await AiAssistantService.recordFeedback(id, session.tenant_id, session.sub, input.feedback, input.comment)

    logActivity(session, "updated", "Assistant feedback", input.feedback === "up" ? "👍" : "👎")
    return NextResponse.json({ ok: true })
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Validation error" }, { status: 400 })
    if (e instanceof AssistantNotFoundError) return NextResponse.json({ error: e.message }, { status: 404 })
    const status = e instanceof Error && e.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status })
  }
}
