import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"
import { RESOURCES } from "@/lib/permissions/resources"
import { parseSseBuffer } from "@/lib/assistant/sse"
import type { ScriptedTurn } from "./fake-anthropic"

process.env.NEXT_PUBLIC_AI_ASSISTANT_ENABLED = "true"

const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const TENANT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const USER_A = "a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1"
const USER_B = "b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1"

const h = vi.hoisted(() => ({
  session: null as null | { sub: string; tenant_id: string; email: string; role: string; exp: number },
  turns: [] as unknown[],
  db: {
    plan: "starter" as string | null,
    conversations: [] as { id: string; tenant_id: string; user_id: string; created_at: string; updated_at: string | null }[],
    messages: [] as Record<string, unknown>[],
  },
}))

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }))
vi.mock("@/lib/log-activity", () => ({ logActivity: vi.fn() }))
vi.mock("@/lib/get-tenant", () => ({
  getTenant: async () => {
    if (!h.session) throw new Error("Unauthorized")
    return h.session
  },
}))
vi.mock("@/lib/anthropic", async () => {
  const { fakeClient } = await import("./fake-anthropic")
  return {
    get anthropic() { return fakeClient(h.turns as ScriptedTurn[]).client },
  }
})
vi.mock("@/app/api/modules/user/user.service", () => ({
  UserService: { getUsersWithWorkTrackingAndDepartment: async () => [] },
}))

// In-memory repository that applies the same tenant/user scoping as the real queries.
vi.mock("@/app/api/modules/ai_assistant/ai_assistant.repository", () => {
  let seq = 0
  const id = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`
  return {
    AiAssistantRepository: {
      findPlanCode: async () => h.db.plan,
      countUserMessagesSince: async (tenantId: string) =>
        h.db.messages.filter((m) => m.tenant_id === tenantId && m.role === "user").length,
      countUserMessagesByUserSince: async (tenantId: string, userId: string) =>
        h.db.messages.filter((m) => m.tenant_id === tenantId && m.role === "user" &&
          h.db.conversations.find((c) => c.id === m.conversation_id)?.user_id === userId).length,
      createConversation: async (tenant_id: string, user_id: string) => {
        const c = { id: id(), tenant_id, user_id, created_at: new Date().toISOString(), updated_at: null }
        h.db.conversations.push(c)
        return c
      },
      findConversation: async (cid: string, tenantId: string, userId: string) =>
        h.db.conversations.find((c) => c.id === cid && c.tenant_id === tenantId && c.user_id === userId) ?? null,
      touchConversation: async () => {},
      insertMessage: async (payload: Record<string, unknown>) => {
        const m = { id: id(), created_at: new Date().toISOString(), ...payload }
        h.db.messages.push(m)
        return m
      },
      findRecentMessages: async (cid: string, tenantId: string, limit: number) =>
        h.db.messages.filter((m) => m.conversation_id === cid && m.tenant_id === tenantId).slice(-limit)
          .map((m) => ({ role: m.role, content: m.content })),
      findUserRoleContext: async () => ({
        roleName: "Admin",
        levels: Object.fromEntries(RESOURCES.map((r) => [r.key, "full"])),
      }),
      staffExists: async () => true,
      findOwnedAssistantMessage: async (mid: string, tenantId: string, userId: string) => {
        const m = h.db.messages.find((x) => x.id === mid && x.tenant_id === tenantId)
        const c = m && h.db.conversations.find((x) => x.id === m.conversation_id)
        return m && c?.user_id === userId ? { id: m.id, role: m.role } : null
      },
      updateFeedback: vi.fn(async (mid: string, tenantId: string, feedback: string, comment: string | null) => {
        const m = h.db.messages.find((x) => x.id === mid && x.tenant_id === tenantId)
        if (m) Object.assign(m, { feedback, feedback_comment: comment })
      }),
    },
  }
})

import { POST } from "@/app/api/assistant/route"
import { PATCH } from "@/app/api/assistant/messages/[id]/feedback/route"

const ANSWER: ScriptedTurn = {
  stop_reason: "tool_use",
  usage: { cache_read_input_tokens: 3000 },
  blocks: [
    { type: "text", text: "Families → \"Export\"." },
    { type: "tool_use", id: "t1", name: "show_link", input: { knowledge_id: "families.export", staff_id: null } },
    { type: "tool_use", id: "t2", name: "cite_knowledge", input: { knowledge_ids: ["families.export"] } },
  ],
}

function ask(body: unknown, headers: Record<string, string> = {}) {
  return POST(new NextRequest("http://localhost/api/assistant", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", ...headers },
  }))
}

async function readEvents(res: Response) {
  return parseSseBuffer(await res.text()).events
}

beforeEach(() => {
  h.session = { sub: USER_A, tenant_id: TENANT_A, email: "a@a.al", role: "Admin", exp: Date.now() + 60_000 }
  h.turns = [ANSWER]
  h.db.plan = "starter"
  h.db.conversations = []
  h.db.messages = []
})

describe("POST /api/assistant", () => {
  it("rejects unauthenticated requests", async () => {
    h.session = null
    const res = await ask({ message: "hi" })
    expect(res.status).toBe(401)
    expect(h.db.messages).toHaveLength(0)
  })

  it("validates the body", async () => {
    expect((await ask({ message: "" })).status).toBe(400)
    expect((await ask({ message: "x".repeat(1001) })).status).toBe(400)
  })

  it("streams an answer, a link and persists both messages with usage and knowledge ids", async () => {
    const res = await ask({ message: "Where do I export families? Mail me at x@y.com" })
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toContain("text/event-stream")
    const events = await readEvents(res)
    expect(events.map((e) => e.event)).toEqual(["meta", "delta", "link", "done"])
    expect(events[2].data).toMatchObject({ href: "/dashboard/families" })

    const [user, assistant] = h.db.messages
    expect(user).toMatchObject({ role: "user", tenant_id: TENANT_A, redacted_count: 1 })
    expect(user.content).toContain("[email]")
    expect(user.content).not.toContain("x@y.com")
    expect(assistant).toMatchObject({
      role: "assistant", knowledge_ids: ["families.export"], cache_read_tokens: 3000, model: "claude-haiku-5-5",
    })
  })

  it("does not let tenant B read or append to tenant A's conversation", async () => {
    const first = await readEvents(await ask({ message: "hi" }))
    const conversationId = (first[0].data as { conversationId: string }).conversationId

    h.session = { sub: USER_B, tenant_id: TENANT_B, email: "b@b.al", role: "Owner", exp: Date.now() + 60_000 }
    const res = await ask({ message: "show me that chat", conversationId })
    expect(res.status).toBe(404)
    expect(h.db.messages.filter((m) => m.tenant_id === TENANT_B)).toHaveLength(0)
    expect(h.db.messages.filter((m) => m.conversation_id === conversationId)).toHaveLength(2)
  })

  it("does not let another user in the same tenant continue someone else's conversation", async () => {
    const first = await readEvents(await ask({ message: "hi" }))
    const conversationId = (first[0].data as { conversationId: string }).conversationId
    h.session = { ...h.session!, sub: USER_B }
    expect((await ask({ message: "hi", conversationId })).status).toBe(404)
  })

  it("enforces the monthly quota with a localized 429", async () => {
    h.db.plan = "starter"
    const conv = { id: "c", tenant_id: TENANT_A, user_id: "someone-else", created_at: "", updated_at: null }
    h.db.conversations.push(conv)
    for (let i = 0; i < 500; i++) h.db.messages.push({ id: `m${i}`, tenant_id: TENANT_A, conversation_id: "c", role: "user", content: "q" })

    const res = await ask({ message: "hi" }, { "Accept-Language": "sq-AL,sq;q=0.9" })
    expect(res.status).toBe(429)
    const body = await res.json()
    expect(body.code).toBe("quota_exceeded")
    expect(body.error).toMatch(/Kopshti juaj/)
    expect(h.db.messages).toHaveLength(500)
  })

  it("does not cap enterprise tenants", async () => {
    h.db.plan = "enterprise"
    h.db.conversations.push({ id: "c", tenant_id: TENANT_A, user_id: "x", created_at: "", updated_at: null })
    for (let i = 0; i < 5000; i++) h.db.messages.push({ id: `m${i}`, tenant_id: TENANT_A, conversation_id: "c", role: "user", content: "q" })
    expect((await ask({ message: "hi" })).status).toBe(200)
  })

  it("rate-limits a user after 10 questions in a minute", async () => {
    let conversationId: string | undefined
    for (let i = 0; i < 10; i++) {
      h.turns = [ANSWER]
      const ev = await readEvents(await ask({ message: `q${i}`, ...(conversationId ? { conversationId } : {}) }))
      conversationId = (ev[0].data as { conversationId: string }).conversationId
    }
    const res = await ask({ message: "one more", conversationId })
    expect(res.status).toBe(429)
    expect((await res.json()).code).toBe("rate_limited")
  })
})

describe("PATCH /api/assistant/messages/[id]/feedback", () => {
  async function seedAnswer() {
    await readEvents(await ask({ message: "hi" }))
    return h.db.messages.find((m) => m.role === "assistant")!.id as string
  }
  const patch = (id: string, body: unknown) =>
    PATCH(new NextRequest(`http://localhost/api/assistant/messages/${id}/feedback`, {
      method: "PATCH", body: JSON.stringify(body), headers: { "Content-Type": "application/json" },
    }), { params: Promise.resolve({ id }) })

  it("records feedback for the owner", async () => {
    const id = await seedAnswer()
    const res = await patch(id, { feedback: "down", comment: "wrong page" })
    expect(res.status).toBe(200)
    expect(h.db.messages.find((m) => m.id === id)).toMatchObject({ feedback: "down", feedback_comment: "wrong page" })
  })

  it("returns 404 for another tenant's message", async () => {
    const id = await seedAnswer()
    h.session = { sub: USER_B, tenant_id: TENANT_B, email: "b@b.al", role: "Owner", exp: Date.now() + 60_000 }
    expect((await patch(id, { feedback: "up" })).status).toBe(404)
    expect(h.db.messages.find((m) => m.id === id)?.feedback).toBeUndefined()
  })

  it("rejects unauthenticated and invalid feedback", async () => {
    const id = await seedAnswer()
    expect((await patch(id, { feedback: "meh" })).status).toBe(400)
    h.session = null
    expect((await patch(id, { feedback: "up" })).status).toBe(401)
  })
})
