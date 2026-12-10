import type Anthropic from "@anthropic-ai/sdk"

type Block =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }

export type ScriptedTurn = {
  blocks: Block[]
  stop_reason: Anthropic.Message["stop_reason"]
  usage?: Partial<Anthropic.Usage>
}

// Minimal stand-in for anthropic.messages.stream(): replays scripted turns in order and records requests.
export function fakeClient(turns: ScriptedTurn[]) {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = []
  let i = 0
  const client = {
    messages: {
      stream(params: Anthropic.MessageCreateParamsNonStreaming) {
        requests.push(structuredClone(params))
        const turn = turns[i++]
        if (!turn) throw new Error("No scripted turn left")
        const events = turn.blocks
          .filter((b): b is Extract<Block, { type: "text" }> => b.type === "text")
          .map((b) => ({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: b.text } }))
        return {
          async *[Symbol.asyncIterator]() { for (const e of events) yield e },
          async finalMessage() {
            return {
              id: `msg_${i}`, type: "message", role: "assistant", model: "claude-haiku-5-5",
              content: turn.blocks, stop_reason: turn.stop_reason, stop_sequence: null,
              usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, ...turn.usage },
            }
          },
        }
      },
    },
  }
  return { client: client as unknown as Pick<Anthropic, "messages">, requests }
}
