import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"
import { fakeSupabase, type Query } from "../security/fake-supabase"

const T1 = "11111111-1111-4111-8111-111111111111"
const ME = "22222222-2222-4222-8222-222222222222"
const CLASS = "55555555-5555-4555-8555-555555555555"
const DOC = "88888888-8888-4888-8888-888888888888"
const INC = "99999999-9999-4999-8999-999999999999"

const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof import("../security/fake-supabase").fakeSupabase>,
  levels: {} as Record<string, string>,
  doc: null as Record<string, unknown> | null,
}))
vi.mock("@/lib/supabase-admin", () => ({ get supabaseAdmin() { return h.db } }))
const logActivity = vi.hoisted(() => vi.fn())
vi.mock("@/lib/log-activity", () => ({ logActivity }))
vi.mock("@/lib/get-tenant", () => ({ getTenant: async () => ({ sub: ME, tenant_id: T1, email: "me@x.ch", role: "x", exp: 0 }) }))
vi.mock("@/lib/permissions/can", () => {
  const level = (r: string) => h.levels[r] ?? "none"
  const rank: Record<string, number> = { view: 1, edit: 2, full: 3 }
  return {
    can: async (_s: unknown, r: string, a: string) => { const l = level(r); return l === "full" || (l !== "none" && l !== "own_only" && rank[l] >= rank[a]) },
    getMyPermissionLevel: async (_s: unknown, r: string) => level(r),
    hasAnyAccess: async (_s: unknown, r: string) => level(r) !== "none",
  }
})

function resolve(q: Query) {
  if (q.table === "documents" && q.op === "select") return { data: h.doc, error: null }
  if (q.table === "incidents") return { data: q.op === "select" && !q.eq.id ? [] : null, error: null }
  return { data: null, error: null }
}

import { DELETE as deleteDocument } from "@/app/api/documents/[documentId]/route"
import { POST as acknowledge } from "@/app/api/parent-actions/incident-ack/route"
import { GET as listIncidents } from "@/app/api/classes/[id]/incidents/route"

beforeEach(() => {
  vi.clearAllMocks()
  h.db = fakeSupabase(resolve)
  h.levels = {}
  h.doc = null
})

describe("documents route never touches incident attachments", () => {
  it("DELETE /api/documents/:id refuses a document attached to an incident, even with documents full", async () => {
    h.levels = { documents: "full" }
    h.doc = { id: DOC, file_url: "incidents/x/y/z.jpg", entity_type: "incident", entity_id: INC, kid_id: null, user_id: null, family_id: null, parent_id: null, class_id: null }
    const res = await deleteDocument(new NextRequest("http://x", { method: "DELETE" }), { params: Promise.resolve({ documentId: DOC }) })
    expect(res.status).toBe(404)
    expect(h.db.queries.some((q) => q.table === "documents" && q.op === "delete")).toBe(false)
  })
})

describe("public acknowledgement endpoint", () => {
  it("gives the same 410 for an unknown token and never says why", async () => {
    const res = await acknowledge(new NextRequest("http://x/api/parent-actions/incident-ack", { method: "POST", body: JSON.stringify({ token: "A".repeat(43), read: true }) }))
    expect(res.status).toBe(410)
    expect(await res.json()).toEqual({ error: "This link is no longer valid." })
  })
  it("400 when the box isn't ticked", async () => {
    const res = await acknowledge(new NextRequest("http://x/api/parent-actions/incident-ack", { method: "POST", body: JSON.stringify({ token: "A".repeat(43), read: false }) }))
    expect(res.status).toBe(400)
  })
})

describe("class incidents route", () => {
  it("403 without incidents view", async () => {
    const res = await listIncidents(new NextRequest("http://x"), { params: Promise.resolve({ id: CLASS }) })
    expect(res.status).toBe(403)
  })
  it("lists tenant + class scoped", async () => {
    h.levels = { incidents: "view" }
    const res = await listIncidents(new NextRequest("http://x"), { params: Promise.resolve({ id: CLASS }) })
    expect(res.status).toBe(200)
    const q = h.db.queries.find((x) => x.table === "incidents")
    expect(q?.eq).toEqual({ tenant_id: T1, class_id: CLASS })
    expect(q?.columns).not.toMatch(/\*/)
  })
})
