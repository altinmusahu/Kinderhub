import { describe, it, expect, vi } from "vitest"
import Anthropic from "@anthropic-ai/sdk"
import { runAssistantTurn } from "@/lib/assistant/runner"
import { buildSystemBlocks } from "@/lib/assistant/prompt"
import { RESOURCES, type PermissionLevel, type ResourceKey } from "@/lib/permissions/resources"

// Opt-in, billed (a fraction of a cent on Haiku 5.5). Run with:
//   ASSISTANT_LIVE_TEST=1 ANTHROPIC_API_KEY=sk-ant-... npx vitest run tests/assistant/live-cache.test.ts
// Sends two consecutive requests from two different roles and checks that the second one reads
// the tools + instructions + knowledge prefix from the prompt cache.

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }))

const LIVE = process.env.ASSISTANT_LIVE_TEST === "1"

const levels = (lvl: PermissionLevel) =>
  Object.fromEntries(RESOURCES.map((r) => [r.key, lvl])) as Record<ResourceKey, PermissionLevel>

describe.skipIf(!LIVE)("live prompt caching (claude-haiku-5-5)", () => {
  it("second consecutive request reads the cached prefix", async () => {
    const client = new Anthropic()
    const deps = {
      client,
      findStaff: async () => ({ permitted: true as const, matches: [] }),
      resolveLink: async () => ({ ok: false as const, reason: "not_permitted" as const }),
    }

    const first = await runAssistantTurn({
      system: buildSystemBlocks({ roleName: "Admin", levels: levels("full") }),
      messages: [{ role: "user", content: "Where can I export the families list?" }],
      deps,
    })
    const second = await runAssistantTurn({
      system: buildSystemBlocks({ roleName: "Assistant", levels: levels("own_only") }),
      messages: [{ role: "user", content: "Si ta shtoj një fëmijë në listën e pritjes?" }],
      deps,
    })

    console.log("first  usage:", first.usage, "\nanswer:", first.text)
    console.log("second usage:", second.usage, "\nanswer:", second.text)

    expect(first.usage.cache_creation_tokens + first.usage.cache_read_tokens).toBeGreaterThan(0)
    expect(second.usage.cache_read_tokens).toBeGreaterThan(0)
  }, 60_000)
})
