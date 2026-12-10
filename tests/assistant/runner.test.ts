import { describe, it, expect, vi } from "vitest"
import { runAssistantTurn } from "@/lib/assistant/runner"
import { fakeClient } from "./fake-anthropic"

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }))

const ARBEN = "33333333-3333-4333-8333-333333333333"
const system = [{ type: "text" as const, text: "sys" }]

function deps(client: ReturnType<typeof fakeClient>["client"]) {
  return {
    client,
    findStaff: vi.fn(async () => ({ permitted: true as const, matches: [{ id: ARBEN, display_name: "Arben Krasniqi", position: "Teacher" }] })),
    resolveLink: vi.fn(async (knowledge_id: string, staffId: string | null) => ({
      ok: true as const, link: { knowledge_id, label: "Change salary", href: `/dashboard/staff/${staffId}?tab=Salary` },
    })),
  }
}

describe("runAssistantTurn", () => {
  it("looks up staff, streams text, emits the link and ends without an extra round for terminal tools", async () => {
    const { client, requests } = fakeClient([
      { stop_reason: "tool_use", blocks: [{ type: "tool_use", id: "t1", name: "find_staff_member", input: { name: "Arben" } }] },
      {
        stop_reason: "tool_use",
        usage: { cache_read_input_tokens: 4000 },
        blocks: [
          { type: "text", text: "Open Arben's Salary tab.\n1. Click \"+ Add salary update\"." },
          { type: "tool_use", id: "t2", name: "show_link", input: { knowledge_id: "staff.salary.change", staff_id: ARBEN } },
          { type: "tool_use", id: "t3", name: "cite_knowledge", input: { knowledge_ids: ["staff.salary.change", "settings.currency"] } },
        ],
      },
    ])
    const d = deps(client)
    const deltas: string[] = []
    const links: unknown[] = []
    const r = await runAssistantTurn({ system, messages: [{ role: "user", content: "salary Arben?" }], deps: d, onText: (t) => deltas.push(t), onLink: (l) => links.push(l) })

    expect(requests).toHaveLength(2) // no third call after show_link/cite_knowledge
    expect(d.findStaff).toHaveBeenCalledWith("Arben")
    expect(d.resolveLink).toHaveBeenCalledWith("staff.salary.change", ARBEN)
    expect(r.text).toBe("Open Arben's Salary tab.\n1. Click \"+ Add salary update\".")
    expect(deltas.join("")).toContain("Add salary update")
    expect(links).toEqual([{ knowledge_id: "staff.salary.change", label: "Change salary", href: `/dashboard/staff/${ARBEN}?tab=Salary` }])
    expect(r.knowledgeIds.sort()).toEqual(["settings.currency", "staff.salary.change"])
    expect(r.usage).toEqual({ input_tokens: 20, output_tokens: 10, cache_read_tokens: 4000, cache_creation_tokens: 0 })

    // Second request carries the tool result back, after the unchanged assistant content.
    const second = requests[1].messages
    expect(second[1]).toMatchObject({ role: "assistant" })
    expect(second[2]).toMatchObject({ role: "user", content: [{ type: "tool_result", tool_use_id: "t1" }] })
  })

  it("records knowledge ids from show_link even when the link is refused", async () => {
    const { client } = fakeClient([{
      stop_reason: "tool_use",
      blocks: [
        { type: "text", text: "You don't have access. Ask an Admin." },
        { type: "tool_use", id: "t1", name: "show_link", input: { knowledge_id: "staff.salary.change", staff_id: null } },
      ],
    }])
    const d = { ...deps(client), resolveLink: vi.fn(async () => ({ ok: false as const, reason: "not_permitted" as const })) }
    const r = await runAssistantTurn({ system, messages: [{ role: "user", content: "x" }], deps: d })
    expect(r.links).toEqual([])
    expect(r.knowledgeIds).toEqual(["staff.salary.change"])
  })

  it("asks the model to continue when it calls a terminal tool before writing any text", async () => {
    const { client, requests } = fakeClient([
      { stop_reason: "tool_use", blocks: [{ type: "tool_use", id: "t1", name: "cite_knowledge", input: { knowledge_ids: ["families.export"] } }] },
      { stop_reason: "end_turn", blocks: [{ type: "text", text: "Families → Export." }] },
    ])
    const r = await runAssistantTurn({ system, messages: [{ role: "user", content: "export?" }], deps: deps(client) })
    expect(requests).toHaveLength(2)
    expect(r.text).toBe("Families → Export.")
    expect(r.knowledgeIds).toEqual(["families.export"])
  })

  it("flags refusals", async () => {
    const { client } = fakeClient([{ stop_reason: "refusal", blocks: [] }])
    const r = await runAssistantTurn({ system, messages: [{ role: "user", content: "x" }], deps: deps(client) })
    expect(r.refused).toBe(true)
  })

  it("ignores unknown cite ids and returns tool errors for bad input", async () => {
    const { client, requests } = fakeClient([
      { stop_reason: "tool_use", blocks: [{ type: "tool_use", id: "t1", name: "find_staff_member", input: { name: "" } }] },
      { stop_reason: "tool_use", blocks: [
        { type: "text", text: "Which employee?" },
        { type: "tool_use", id: "t2", name: "cite_knowledge", input: { knowledge_ids: ["made.up", "staff.add"] } },
      ] },
    ])
    const r = await runAssistantTurn({ system, messages: [{ role: "user", content: "x" }], deps: deps(client) })
    expect(requests[1].messages[2]).toMatchObject({ content: [{ tool_use_id: "t1", is_error: true }] })
    expect(r.knowledgeIds).toEqual(["staff.add"])
  })
})
