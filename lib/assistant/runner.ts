import type Anthropic from "@anthropic-ai/sdk"
import {
  ASSISTANT_EFFORT, ASSISTANT_MAX_TOKENS, ASSISTANT_MAX_TOOL_ROUNDS, ASSISTANT_MODEL,
} from "./config"
import {
  ASSISTANT_TOOLS, TERMINAL_TOOLS, TOOL_CITE, TOOL_FIND_STAFF, TOOL_SHOW_LINK,
  citeInputSchema, findStaffInputSchema, showLinkInputSchema,
} from "./tools"
import { getKnowledgeEntry } from "./knowledge"
import type { AssistantLink } from "./links"
import type { AiUsage } from "@/app/api/modules/ai_assistant/ai_assistant.types"
import type { ShowLinkResult, StaffLookupResult } from "@/app/api/modules/ai_assistant/ai_assistant.service"

export type RunnerDeps = {
  client: Pick<Anthropic, "messages">
  findStaff: (name: string) => Promise<StaffLookupResult>
  resolveLink: (knowledgeId: string, staffId: string | null) => Promise<ShowLinkResult>
}

export type RunTurnInput = {
  system: Anthropic.TextBlockParam[]
  messages: Anthropic.MessageParam[]
  deps: RunnerDeps
  onText?: (delta: string) => void
  onLink?: (link: AssistantLink) => void
  signal?: AbortSignal
}

export type RunTurnResult = {
  text: string
  knowledgeIds: string[]
  links: AssistantLink[]
  usage: AiUsage
  refused: boolean
  stopReason: string | null
}

export function buildRequest(system: Anthropic.TextBlockParam[], messages: Anthropic.MessageParam[]): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model: ASSISTANT_MODEL,
    max_tokens: ASSISTANT_MAX_TOKENS,
    // Thinking stays at the model default (adaptive on Haiku 5.5); effort keeps it short.
    output_config: { effort: ASSISTANT_EFFORT },
    tools: [...ASSISTANT_TOOLS],
    system,
    messages,
  }
}

function toolResult(id: string, content: unknown, isError = false): Anthropic.ToolResultBlockParam {
  return {
    type: "tool_result",
    tool_use_id: id,
    content: typeof content === "string" ? content : JSON.stringify(content),
    ...(isError ? { is_error: true } : {}),
  }
}

// One user message → one assistant answer. Runs the manual tool loop, streaming text deltas
// out as they arrive. show_link / cite_knowledge are "terminal": when they are the only pending
// tool calls and the answer text exists, the turn ends without another model round trip.
export async function runAssistantTurn({ system, messages, deps, onText, onLink, signal }: RunTurnInput): Promise<RunTurnResult> {
  const convo: Anthropic.MessageParam[] = [...messages]
  const usage: AiUsage = { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_creation_tokens: 0 }
  const knowledgeIds = new Set<string>()
  const links: AssistantLink[] = []
  let text = ""
  let refused = false
  let stopReason: string | null = null

  const emit = (delta: string) => {
    text += delta
    onText?.(delta)
  }

  for (let round = 0; round < ASSISTANT_MAX_TOOL_ROUNDS; round++) {
    const stream = deps.client.messages.stream(buildRequest(system, convo), { signal })
    let roundHasText = false
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        // Separate text written in different rounds (e.g. before and after a staff lookup).
        if (!roundHasText && text && !text.endsWith("\n")) emit("\n\n")
        roundHasText = true
        emit(event.delta.text)
      }
    }
    const message = await stream.finalMessage()

    usage.input_tokens += message.usage.input_tokens ?? 0
    usage.output_tokens += message.usage.output_tokens ?? 0
    usage.cache_read_tokens += message.usage.cache_read_input_tokens ?? 0
    usage.cache_creation_tokens += message.usage.cache_creation_input_tokens ?? 0
    stopReason = message.stop_reason

    if (message.stop_reason === "refusal") {
      refused = true
      break
    }

    const toolUses = message.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use")
    if (message.stop_reason !== "tool_use" || toolUses.length === 0) break

    const results: Anthropic.ToolResultBlockParam[] = []
    for (const tu of toolUses) {
      results.push(await handleToolUse(tu, deps, knowledgeIds, links, onLink))
    }

    const onlyTerminal = toolUses.every((tu) => TERMINAL_TOOLS.has(tu.name))
    if (onlyTerminal && text.trim()) break

    // Pass the assistant content back unchanged (thinking blocks included), then the results.
    convo.push({ role: "assistant", content: message.content }, { role: "user", content: results })
  }

  return { text: text.trim(), knowledgeIds: [...knowledgeIds], links, usage, refused, stopReason }
}

async function handleToolUse(
  tu: Anthropic.ToolUseBlock,
  deps: RunnerDeps,
  knowledgeIds: Set<string>,
  links: AssistantLink[],
  onLink?: (link: AssistantLink) => void,
): Promise<Anthropic.ToolResultBlockParam> {
  try {
    if (tu.name === TOOL_FIND_STAFF) {
      const input = findStaffInputSchema.safeParse(tu.input)
      if (!input.success) return toolResult(tu.id, "Invalid input: name is required.", true)
      const result = await deps.findStaff(input.data.name)
      if (!result.permitted) {
        return toolResult(tu.id, {
          error: "not_permitted",
          message: "The current user's role has no access to staff records, so employees cannot be looked up. Explain the general steps and that they need staff access.",
        })
      }
      return toolResult(tu.id, { matches: result.matches })
    }

    if (tu.name === TOOL_SHOW_LINK) {
      const input = showLinkInputSchema.safeParse(tu.input)
      if (!input.success) return toolResult(tu.id, "Invalid input: knowledge_id must be a known entry and staff_id an id from find_staff_member or null.", true)
      if (getKnowledgeEntry(input.data.knowledge_id)) knowledgeIds.add(input.data.knowledge_id)
      const result = await deps.resolveLink(input.data.knowledge_id, input.data.staff_id)
      if (!result.ok) return toolResult(tu.id, `Link not shown (${result.reason}).`)
      if (!links.some((l) => l.href === result.link.href)) {
        links.push(result.link)
        onLink?.(result.link)
      }
      return toolResult(tu.id, "Link shown to the user.")
    }

    if (tu.name === TOOL_CITE) {
      const input = citeInputSchema.safeParse(tu.input)
      if (!input.success) return toolResult(tu.id, "Invalid input.", true)
      for (const id of input.data.knowledge_ids) if (getKnowledgeEntry(id)) knowledgeIds.add(id)
      return toolResult(tu.id, "Recorded.")
    }

    return toolResult(tu.id, `Unknown tool: ${tu.name}`, true)
  } catch {
    return toolResult(tu.id, "The tool failed. Answer without it.", true)
  }
}
