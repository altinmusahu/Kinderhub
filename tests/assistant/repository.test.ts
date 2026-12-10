import { describe, it, expect, vi } from "vitest"

// Fake Supabase query builder: records filters and serves rows page by page.
const state = vi.hoisted(() => ({
  rows: [] as { tenant_id: string; knowledge_ids: string[] | null }[],
  filters: [] as unknown[][],
}))

vi.mock("@/lib/supabase-admin", () => {
  function builder() {
    let tenant: string | undefined
    let range: [number, number] = [0, Infinity]
    const q: Record<string, unknown> = {}
    const chain = (name: string) => (...args: unknown[]) => {
      state.filters.push([name, ...args])
      if (name === "eq" && args[0] === "tenant_id") tenant = args[1] as string
      if (name === "range") range = [args[0] as number, args[1] as number]
      return q
    }
    for (const m of ["select", "eq", "not", "gte", "order", "range"]) q[m] = chain(m)
    q.then = (resolve: (v: unknown) => void) => {
      const filtered = state.rows.filter((r) => !tenant || r.tenant_id === tenant)
      resolve({ data: filtered.slice(range[0], range[1] + 1), error: null })
    }
    return q
  }
  return { supabaseAdmin: { from: () => builder() } }
})

import { AiAssistantRepository } from "@/app/api/modules/ai_assistant/ai_assistant.repository"

describe("countQuestionsByKnowledgeId", () => {
  it("counts each answer once per entry, sorted by demand, optionally per tenant", async () => {
    state.rows = [
      { tenant_id: "A", knowledge_ids: ["billing.invoices", "families.balance"] },
      { tenant_id: "A", knowledge_ids: ["billing.invoices", "billing.invoices"] },
      { tenant_id: "B", knowledge_ids: ["messages.inbox"] },
      { tenant_id: "B", knowledge_ids: ["billing.invoices"] },
    ]
    const since = new Date("2026-12-01T00:00:00Z")

    expect(await AiAssistantRepository.countQuestionsByKnowledgeId(undefined, since)).toEqual([
      { knowledge_id: "billing.invoices", count: 3 },
      { knowledge_id: "families.balance", count: 1 },
      { knowledge_id: "messages.inbox", count: 1 },
    ])
    expect(await AiAssistantRepository.countQuestionsByKnowledgeId("B", since)).toEqual([
      { knowledge_id: "billing.invoices", count: 1 },
      { knowledge_id: "messages.inbox", count: 1 },
    ])
    expect(state.filters).toContainEqual(["eq", "role", "assistant"])
    expect(state.filters).toContainEqual(["gte", "created_at", since.toISOString()])
  })

  it("pages through more than 1000 rows", async () => {
    state.rows = Array.from({ length: 2500 }, () => ({ tenant_id: "A", knowledge_ids: ["calendar.events"] }))
    expect(await AiAssistantRepository.countQuestionsByKnowledgeId("A", new Date(0))).toEqual([
      { knowledge_id: "calendar.events", count: 2500 },
    ])
  })
})
