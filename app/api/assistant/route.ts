import { NextRequest, NextResponse } from "next/server"
import { ZodError } from "zod"
import { getTenant } from "@/lib/get-tenant"
import { anthropic } from "@/lib/anthropic"
import type { SessionPayload } from "@/lib/auth"
import { askAssistantSchema } from "@/app/api/modules/ai_assistant/ai_assistant.validation"
import {
  AiAssistantService, AssistantNotFoundError, AssistantQuotaError, AssistantRateLimitError,
} from "@/app/api/modules/ai_assistant/ai_assistant.service"
import { ASSISTANT_HISTORY_LIMIT, ASSISTANT_MODEL, isAssistantEnabled } from "@/lib/assistant/config"
import { buildSystemBlocks } from "@/lib/assistant/prompt"
import { maskPii } from "@/lib/assistant/pii"
import { pickLang, t } from "@/lib/assistant/messages"
import { runAssistantTurn } from "@/lib/assistant/runner"
import type Anthropic from "@anthropic-ai/sdk"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Server-Sent Events, one JSON payload per event:
//   meta  { conversationId, userMessageId }
//   delta { text }
//   link  { knowledge_id, label, href }
//   done  { messageId, knowledgeIds }
//   error { error }
function sse(event: string, data: unknown): Uint8Array {
  return new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

export async function POST(req: NextRequest) {
  if (!isAssistantEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const lang = pickLang(req.headers.get("accept-language"), req.cookies.get("locale")?.value)

  let session: SessionPayload
  try {
    session = await getTenant()
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const { tenant_id: tenantId, sub: userId } = session

  try {
    const input = askAssistantSchema.parse(await req.json())

    // Limits first, so rejected requests never create an empty conversation.
    await AiAssistantService.assertWithinRateLimit(tenantId, userId)
    await AiAssistantService.assertWithinQuota(tenantId)
    const conversation = await AiAssistantService.getOrCreateConversation(tenantId, userId, input.conversationId)

    const masked = maskPii(input.message)
    if (masked.redactions > 0) {
      // Content is never logged; only that masking happened.
      console.info(`[assistant] masked ${masked.redactions} email/phone value(s) in a message (tenant ${tenantId})`)
    }

    const [roleContext, history] = await Promise.all([
      AiAssistantService.getUserRoleContext(tenantId, userId),
      AiAssistantService.getHistory(conversation.id, tenantId, ASSISTANT_HISTORY_LIMIT),
    ])

    // Persist the question before calling the model: it counts toward quota/rate limit even if the call fails.
    const userMessage = await AiAssistantService.saveMessage({
      tenant_id: tenantId,
      conversation_id: conversation.id,
      role: "user",
      content: masked.text,
      redacted_count: masked.redactions,
    })

    const messages: Anthropic.MessageParam[] = [
      ...dropLeadingAssistant(history).map((m) => ({ role: m.role, content: m.content })),
      { role: "user", content: masked.text },
    ]
    const system = buildSystemBlocks(roleContext)

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: string, data: unknown) => {
          try { controller.enqueue(sse(event, data)) } catch { /* client went away */ }
        }
        send("meta", { conversationId: conversation.id, userMessageId: userMessage.id })

        try {
          const result = await runAssistantTurn({
            system,
            messages,
            signal: req.signal,
            deps: {
              client: anthropic,
              findStaff: (name) => AiAssistantService.findStaffMembers(tenantId, userId, roleContext.levels.staff, name),
              resolveLink: (knowledgeId, staffId) => AiAssistantService.resolveShowLink(tenantId, userId, roleContext.levels, knowledgeId, staffId),
            },
            onText: (delta) => send("delta", { text: delta }),
            onLink: (link) => send("link", link),
          })

          const content = result.refused || !result.text ? t(lang, result.refused ? "refusal" : "generic") : result.text
          if (result.refused || !result.text) send("delta", { text: content })

          const saved = await AiAssistantService.saveMessage({
            tenant_id: tenantId,
            conversation_id: conversation.id,
            role: "assistant",
            content,
            knowledge_ids: result.knowledgeIds.length ? result.knowledgeIds : null,
            links: result.links.length ? result.links : null,
            input_tokens: result.usage.input_tokens,
            output_tokens: result.usage.output_tokens,
            cache_read_tokens: result.usage.cache_read_tokens,
            cache_creation_tokens: result.usage.cache_creation_tokens,
            model: ASSISTANT_MODEL,
          })
          send("done", { messageId: saved.id, knowledgeIds: result.knowledgeIds })
        } catch (e) {
          console.error("[assistant] turn failed:", e instanceof Error ? e.message : e)
          send("error", { error: t(lang, "generic") })
        } finally {
          controller.close()
        }
      },
    })

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    })
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Validation error" }, { status: 400 })
    if (e instanceof AssistantNotFoundError) return NextResponse.json({ error: e.message }, { status: 404 })
    if (e instanceof AssistantRateLimitError) return NextResponse.json({ error: t(lang, "rateLimit"), code: "rate_limited" }, { status: 429 })
    if (e instanceof AssistantQuotaError) return NextResponse.json({ error: t(lang, "quota"), code: "quota_exceeded" }, { status: 429 })
    console.error("[assistant] request failed:", e instanceof Error ? e.message : e)
    return NextResponse.json({ error: t(lang, "generic") }, { status: 500 })
  }
}

// The API requires the first message to be from the user; a truncated history window can start
// with an assistant reply.
function dropLeadingAssistant<T extends { role: string }>(history: T[]): T[] {
  const first = history.findIndex((m) => m.role === "user")
  return first === -1 ? [] : history.slice(first)
}
