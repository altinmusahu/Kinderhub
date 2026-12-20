// Child protection: proves that Admins and teachers can't read concerns (acceptance), that any
// staff member can submit write-only, and that nothing restricted leaks into activities,
// notifications, the AI context or a child's Health access log.
import { readFileSync } from "node:fs"
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeSupabase, type Query } from "../security/fake-supabase"

const T1 = "11111111-1111-4111-8111-111111111111"
const OWNER = "22222222-2222-4222-8222-222222222222"
const ADMIN = "33333333-3333-4333-8333-333333333333"
const TEACHER = "44444444-4444-4444-8444-444444444444"
const LEAD = "55555555-5555-4555-8555-555555555555"
const EX_LEAD = "66666666-6666-4666-8666-666666666666"
const KID = "77777777-7777-4777-8777-777777777777"
const CONCERN = "88888888-8888-4888-8888-888888888888"
const ENTRY = "99999999-9999-4999-8999-999999999999"
const OWNER_ROLE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"

type User = { id: string; name: string; lastname: string; is_active: boolean; owner: boolean }
const USERS: User[] = [
  { id: OWNER, name: "Olivia", lastname: "Owner", is_active: true, owner: true },
  { id: ADMIN, name: "Adam", lastname: "Admin", is_active: true, owner: false },
  { id: TEACHER, name: "Tina", lastname: "Teacher", is_active: true, owner: false },
  { id: LEAD, name: "Lea", lastname: "Lead", is_active: true, owner: false },
  { id: EX_LEAD, name: "Ex", lastname: "Lead", is_active: false, owner: false },
]

const h = vi.hoisted(() => ({
  session: { sub: "", tenant_id: "", email: "x@x.ch", role: "x", exp: 0 },
  db: null as unknown as ReturnType<typeof import("../security/fake-supabase").fakeSupabase>,
  concerns: [] as Record<string, unknown>[],
  entries: [] as Record<string, unknown>[],
  inserts: {} as Record<string, unknown[]>,
  leads: [] as string[],
}))
vi.mock("@/lib/supabase-admin", () => ({ get supabaseAdmin() { return h.db } }))
vi.mock("@/lib/get-tenant", () => ({ getTenant: async () => h.session }))
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }))

import { can, getMyPermissionLevel } from "@/lib/permissions/can"
import { childProtectionAccess } from "@/lib/permissions/child-protection"
import { GET as listConcerns, POST as submitConcern } from "@/app/api/child-protection/concerns/route"
import { GET as getConcern } from "@/app/api/child-protection/concerns/[id]/route"
import { POST as addEntry } from "@/app/api/child-protection/concerns/[id]/entries/route"
import { POST as decide } from "@/app/api/child-protection/concerns/[id]/decision/route"
import { POST as setStatus } from "@/app/api/child-protection/concerns/[id]/status/route"
import { GET as accessLog } from "@/app/api/child-protection/concerns/[id]/access-log/route"
import { GET as attachment } from "@/app/api/child-protection/concerns/[id]/entries/[entryId]/files/[index]/route"
import { GET as setup } from "@/app/api/child-protection/setup/route"
import { PUT as putLeads } from "@/app/api/child-protection/leads/route"
import { PUT as putKesb } from "@/app/api/child-protection/kesb-contacts/route"
import { upsertPermissionsSchema } from "@/app/api/modules/roles/roles.validation"
import { renderUserContext } from "@/lib/assistant/prompt"
import { RESOURCES, type PermissionLevel, type ResourceKey } from "@/lib/permissions/resources"
import { DEFAULT_ROLES } from "@/lib/permissions/default-roles"
import { SensitiveAccessRepository } from "@/app/api/modules/sensitive_access/sensitive_access.repository"
import { flowSteps, statusAfterDecision, statusAfterParentMeeting } from "@/lib/child-protection"

const today = new Date().toISOString().slice(0, 10)
const as = (id: string) => { h.session = { ...h.session, sub: id, tenant_id: T1 } }
const tablesRead = () => h.db.queries.filter((q) => q.op === "select").map((q) => q.table)
const params = <T,>(p: T) => ({ params: Promise.resolve(p) })
const json = (url: string, method: string, body: unknown) =>
  new NextRequest(`http://localhost${url}`, { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } })

function resolve(q: Query) {
  if (q.op === "insert") {
    const rows = (Array.isArray(q.payload) ? q.payload : [q.payload]) as Record<string, unknown>[]
    ;(h.inserts[q.table] ??= []).push(...rows)
    const row = { created_at: "2026-12-21T10:00:00.000Z", updated_at: "2026-12-21T10:00:00.000Z", ...rows[0] }
    if (q.table === "concerns") h.concerns.push(row)
    if (q.table === "concern_entries") h.entries.push(row)
    return { data: row, error: null }
  }
  if (q.op === "update" && q.table === "concerns") {
    const c = h.concerns.find((x) => x.id === q.eq.id)!
    Object.assign(c, q.payload)
    return { data: c, error: null }
  }
  switch (q.table) {
    case "users": {
      if (q.columns?.includes("role:roles")) {
        const u = USERS.find((x) => x.id === q.eq.id)
        return { data: u ? { id: u.id, is_active: u.is_active, role: { is_owner_role: u.owner } } : null, error: null }
      }
      if (q.columns === "role_id") return { data: { role_id: "some-role" }, error: null }
      if (q.columns === "id") return { data: USERS.find((x) => x.id === q.eq.id) ?? null, error: null }
      if (q.columns?.startsWith("email")) return { data: [], error: null }
      const ids = q.in?.id as string[] | undefined
      return { data: USERS.filter((u) => !ids || ids.includes(u.id)), error: null }
    }
    case "tenant_settings":
      return q.eq.key === "child_protection.leads"
        ? { data: { id: "s", tenant_id: T1, key: q.eq.key, value: { user_ids: h.leads }, updated_by: null, updated_at: "x" }, error: null }
        : { data: null, error: null }
    // A stray "full" row for every role: it must never matter for child_protection.
    case "role_permissions": return { data: { level: "full" }, error: null }
    case "roles": return q.columns === "id" ? { data: { id: q.eq.id }, error: null } : { data: [{ id: OWNER_ROLE, is_owner_role: true }], error: null }
    case "kids": {
      const kid = { id: KID, firstname: "Mia", lastname: "Muster", class_id: null, status: "enrolled" }
      return { data: q.eq.id ? (q.eq.id === KID ? kid : null) : [kid], error: null }
    }
    case "concerns": return { data: q.eq.id ? h.concerns.find((c) => c.id === q.eq.id) ?? null : h.concerns, error: null }
    case "concern_entries": return { data: q.eq.id ? h.entries.find((e) => e.id === q.eq.id) ?? null : h.entries, error: null }
    default: return { data: [], error: null }
  }
}

const existingConcern = () => ({
  id: CONCERN, tenant_id: T1, kid_id: KID, observed_at: "2026-12-20T08:00:00.000Z", observed_by: TEACHER,
  category: "neglect", description: "Came without a jacket in the snow, third time this week.",
  child_statements: "\"Mum was sleeping.\"", actions_taken: null, status: "open",
  kesb_reported_at: null, kesb_reference: null, closed_reason: null,
  created_at: "2026-12-20T09:00:00.000Z", updated_at: "2026-12-20T09:00:00.000Z",
})

beforeEach(() => {
  h.concerns = [existingConcern()]
  h.entries = [{
    id: ENTRY, tenant_id: T1, concern_id: CONCERN, entry_type: "note", occurred_at: "2026-12-20T10:00:00.000Z",
    author_id: LEAD, body: "Spoke to the group lead.", participants: null, decision: null, from_status: null, to_status: null,
    attachments: [{ path: `${T1}/${CONCERN}/${ENTRY}/x-photo.jpg`, name: "photo.jpg", mime: "image/jpeg", size: 10 }],
    created_at: "2026-12-20T10:00:00.000Z",
  }]
  h.inserts = {}
  h.leads = [LEAD, EX_LEAD]
  h.db = fakeSupabase(resolve)
})

describe("acceptance: Admins and teachers can't read concerns", () => {
  it("resolves child_protection from Owner + leads, never from role_permissions", async () => {
    for (const [id, expected] of [[OWNER, true], [LEAD, true], [ADMIN, false], [TEACHER, false], [EX_LEAD, false]] as const) {
      as(id)
      expect(await can(h.session, "child_protection", "view"), id).toBe(expected)
      expect(await getMyPermissionLevel(h.session, "child_protection"), id).toBe(expected ? "full" : "none")
    }
    // The stray "full" role row was never consulted for child_protection.
    expect(h.db.queries.filter((q) => q.table === "role_permissions")).toHaveLength(0)
  })

  it("an Admin whose role row says full still has no access", async () => {
    as(ADMIN)
    expect(await childProtectionAccess(h.session)).toEqual({ allowed: false, isOwner: false, isLead: false })
  })

  for (const [who, id] of [["Admin", ADMIN], ["Teacher", TEACHER]] as const) {
    it(`${who}: every read and write route answers 403 without touching the concern`, async () => {
      as(id)
      const responses = [
        await listConcerns(new NextRequest("http://localhost/api/child-protection/concerns")),
        await getConcern(new NextRequest("http://localhost/x"), params({ id: CONCERN })),
        await accessLog(new NextRequest("http://localhost/x"), params({ id: CONCERN })),
        await attachment(new NextRequest("http://localhost/x"), params({ id: CONCERN, entryId: ENTRY, index: "0" })),
        await addEntry(json("/x", "POST", { entry_type: "note", occurred_at: "2026-12-20T10:00:00Z", body: "x" }), params({ id: CONCERN })),
        await decide(json("/x", "POST", { decision: "monitor", reasoning: "x" }), params({ id: CONCERN })),
        await setStatus(json("/x", "POST", { status: "closed", reason: "x" }), params({ id: CONCERN })),
        await setup(),
        await putKesb(json("/x", "PUT", { contacts: [] })),
        await putLeads(json("/x", "PUT", { user_ids: [id] })),
      ]
      for (const r of responses) expect(r.status).toBe(403)
      const bodies = await Promise.all(responses.map((r) => r.text()))
      for (const b of bodies) {
        expect(b).not.toContain("jacket")
        expect(b).not.toContain("Mia")
      }
      expect(tablesRead()).not.toContain("concerns")
      expect(tablesRead()).not.toContain("concern_entries")
      expect(h.inserts.concern_entries).toBeUndefined()
      expect(h.inserts.sensitive_data_access_log).toBeUndefined()
      expect(h.db.queries.some((q) => q.op === "update" || q.op === "upsert")).toBe(false)
    })
  }

  it("the answer is the same for a concern that doesn't exist (no existence leak)", async () => {
    as(TEACHER)
    const r = await getConcern(new NextRequest("http://localhost/x"), params({ id: "00000000-0000-4000-8000-000000000000" }))
    expect(r.status).toBe(403)
  })

  it("the Owner and a lead can read, and every view is logged first (D6)", async () => {
    for (const id of [OWNER, LEAD]) {
      as(id)
      h.inserts = {}
      const list = await listConcerns(new NextRequest("http://localhost/api/child-protection/concerns"))
      expect(list.status).toBe(200)
      expect((await list.json())[0].kid_name).toBe("Mia Muster")
      const one = await getConcern(new NextRequest("http://localhost/x"), params({ id: CONCERN }))
      expect(one.status).toBe(200)
      const body = await one.json()
      expect(body.concern.description).toContain("jacket")
      expect(JSON.stringify(body)).not.toContain(T1 + "/") // storage paths never leave the server
      const logs = h.inserts.sensitive_data_access_log as Record<string, unknown>[]
      expect(logs.map((l) => [l.resource, l.action, l.context, l.user_id])).toEqual([
        ["child_protection", "view", "concern_list", id],
        ["child_protection", "view", "concern", id],
      ])
      expect(logs[1]).toMatchObject({ subject_type: "concern", subject_id: CONCERN, kid_ids: [KID] })
    }
  })
})

describe("any staff member can submit, write-only", () => {
  const report = { kid_id: KID, observed_at: new Date(Date.now() - 3600_000).toISOString(), category: "physical", description: "Bruise on the left arm, shaped like fingers." }

  it("a teacher submits and gets a receipt only; leads + Owner are notified without names", async () => {
    as(TEACHER)
    const r = await submitConcern(json("/api/child-protection/concerns", "POST", report))
    expect(r.status).toBe(201)
    const receipt = await r.json()
    expect(Object.keys(receipt).sort()).toEqual(["id", "submitted_at"])

    const stored = h.inserts.concerns![0] as Record<string, unknown>
    expect(stored).toMatchObject({ observed_by: TEACHER, status: "open", kid_id: KID, id: receipt.id })
    // D6 record is written before the concern.
    const order = h.db.queries.filter((q) => q.op === "insert").map((q) => q.table)
    expect(order.indexOf("sensitive_data_access_log")).toBeLessThan(order.indexOf("concerns"))
    expect(h.inserts.sensitive_data_access_log![0]).toMatchObject({ resource: "child_protection", action: "edit", context: "concern_submit" })

    // Activity: the fixed line, no names, no executor, no metadata.
    expect(h.inserts.activities).toEqual([expect.objectContaining({
      activity: "Restricted record updated", executor_id: null, metadata: null, entity_type: "Restricted record",
    })])
    // Notifications: the active lead and the Owner role; never the inactive ex-lead; fixed text.
    const notes = h.inserts.notifications as Record<string, unknown>[]
    expect(notes.map((n) => n.user_id ?? n.role_id).sort()).toEqual([LEAD, OWNER_ROLE].sort())
    for (const n of notes) {
      expect(n.type).toBe("child_protection")
      expect(`${n.title} ${n.body}`).not.toMatch(/Mia|Muster|Bruise|physical|Tina/i)
    }
    // The teacher still can't read it back.
    const back = await getConcern(new NextRequest("http://localhost/x"), params({ id: receipt.id }))
    expect(back.status).toBe(403)
  })

  it("rejects an unknown child, a future date and an AHV number", async () => {
    as(TEACHER)
    expect((await submitConcern(json("/x", "POST", { ...report, kid_id: "00000000-0000-4000-8000-000000000000" }))).status).toBe(400)
    expect((await submitConcern(json("/x", "POST", { ...report, observed_at: "2099-01-01T00:00:00.000Z" }))).status).toBe(400)
    expect((await submitConcern(json("/x", "POST", { ...report, description: "Father 756.1234.5678.97 shouted" }))).status).toBe(400)
    expect(h.inserts.concerns).toBeUndefined()
  })
})

describe("guided flow", () => {
  it("a decision needs a recorded consultation first; then it moves the status", async () => {
    as(LEAD)
    const early = await decide(json("/x", "POST", { decision: "monitor", reasoning: "Watch closely" }), params({ id: CONCERN }))
    expect(early.status).toBe(400)
    expect(await early.json()).toEqual({ error: expect.stringContaining("Consult") })

    const c = await addEntry(json("/x", "POST", { entry_type: "consultation", occurred_at: new Date(Date.now() - 60_000).toISOString(), body: "Discussed with the Owner", participants: "Olivia Owner" }), params({ id: CONCERN }))
    expect(c.status).toBe(201)
    const kesb = await decide(json("/x", "POST", { decision: "report_to_kesb", reasoning: "Repeated injuries", kesb_reported_at: today, kesb_reference: "K-12" }), params({ id: CONCERN }))
    expect(kesb.status).toBe(201)
    expect(h.concerns[0]).toMatchObject({ status: "reported_to_kesb", kesb_reported_at: today, kesb_reference: "K-12" })
    expect(h.inserts.concern_entries!.at(-1)).toMatchObject({ entry_type: "decision", decision: "report_to_kesb", from_status: "open", to_status: "reported_to_kesb" })
  })

  it("a KESB report needs its date; closing needs a reason; only closed concerns reopen", async () => {
    as(OWNER)
    expect((await decide(json("/x", "POST", { decision: "report_to_kesb", reasoning: "x" }), params({ id: CONCERN }))).status).toBe(400)
    expect((await setStatus(json("/x", "POST", { status: "closed", reason: " " }), params({ id: CONCERN }))).status).toBe(400)
    expect((await setStatus(json("/x", "POST", { status: "open", reason: "x" }), params({ id: CONCERN }))).status).toBe(400)
    expect((await setStatus(json("/x", "POST", { status: "closed", reason: "Family moved away" }), params({ id: CONCERN }))).status).toBe(200)
    expect(h.concerns[0]).toMatchObject({ status: "closed", closed_reason: "Family moved away" })
  })

  it("pure helpers", () => {
    expect(statusAfterDecision("monitor", "open")).toBe("monitoring")
    expect(statusAfterDecision("talk_to_parents", "monitoring")).toBe("monitoring")
    expect(statusAfterDecision("report_to_kesb", "discussed_with_parents")).toBe("reported_to_kesb")
    expect(statusAfterParentMeeting("open")).toBe("discussed_with_parents")
    expect(statusAfterParentMeeting("reported_to_kesb")).toBe("reported_to_kesb")
    expect(flowSteps({ entryTypes: ["note"], decisions: [] }).map((s) => s.done)).toEqual([true, false, false])
    expect(flowSteps({ entryTypes: ["consultation", "decision"], decisions: ["monitor"] }).map((s) => s.done)).toEqual([true, true, true])
  })
})

describe("setup", () => {
  it("only the Owner names leads; a lead can't add someone", async () => {
    as(LEAD)
    expect((await putLeads(json("/x", "PUT", { user_ids: [LEAD, ADMIN] }))).status).toBe(403)
    as(OWNER)
    expect((await putLeads(json("/x", "PUT", { user_ids: [LEAD, EX_LEAD] }))).status).toBe(400) // inactive
    const ok = await putLeads(json("/x", "PUT", { user_ids: [LEAD] }))
    expect(ok.status).toBe(200)
    expect(h.db.queries.find((q) => q.op === "upsert")?.payload).toMatchObject({ key: "child_protection.leads", value: { user_ids: [LEAD] } })
  })
})

describe("no leaks elsewhere", () => {
  it("no role can be given child_protection, and default roles hold none", () => {
    expect(upsertPermissionsSchema.safeParse([{ resource: "child_protection", level: "full" }]).success).toBe(false)
    expect(upsertPermissionsSchema.safeParse([{ resource: "child_protection", level: "view" }]).success).toBe(false)
    expect(upsertPermissionsSchema.safeParse([{ resource: "child_protection", level: "none" }]).success).toBe(true)
    for (const r of DEFAULT_ROLES) expect(r.permissions.child_protection, r.name).toBe("none")
  })

  it("the AI assistant's context never mentions child protection", () => {
    const levels = Object.fromEntries(RESOURCES.map((r) => [r.key, "full"])) as Record<ResourceKey, PermissionLevel>
    expect(renderUserContext({ roleName: "Owner", levels })).not.toMatch(/child_protection|child protection/i)
  })

  it("a child's Health access log excludes child-protection rows", async () => {
    await SensitiveAccessRepository.findForKid(T1, KID, 50)
    const q = h.db.queries.find((x) => x.table === "sensitive_data_access_log")!
    expect(q.neq).toEqual({ resource: "child_protection" })
  })

  it("search, exports, documents and the assistant never read the restricted tables", () => {
    const files = [
      "app/api/modules/search/search.repository.ts", "app/api/modules/search/search.service.ts",
      "app/api/children/export/route.ts", "app/api/children/health-export/route.ts", "app/api/families/export/route.ts",
      "app/api/users/export/route.ts", "app/api/billing/export/route.ts",
      "app/api/modules/documents/documents.repository.ts", "app/api/modules/documents/documents.service.ts",
      "app/api/modules/ai_assistant/ai_assistant.repository.ts", "app/api/modules/ai_assistant/ai_assistant.service.ts",
      "lib/assistant/tools.ts", "lib/assistant/prompt.ts",
    ]
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/concerns|concern_entries|child-protection/)
  })

  it("the migrations keep it separate, append-only and ungrantable", () => {
    const tables = readFileSync("supabase/migrations/20261221100000_child_protection_concerns.sql", "utf8")
    expect(tables).toMatch(/raise exception 'Child-protection entries are append-only'/)
    expect(tables).toMatch(/grant select, insert on public\.concern_entries to service_role/)
    expect(tables).toMatch(/revoke all on public\.concerns, public\.concern_entries from public, anon, authenticated/)
    expect(tables).not.toMatch(/references public\.(documents|incidents|kid_medical_notes)/)
    const perm = readFileSync("supabase/migrations/20261221100100_child_protection_permission.sql", "utf8")
    expect(perm).toMatch(/check \(resource <> 'child_protection' or level = 'none'\)/)
    const bucket = readFileSync("supabase/migrations/20261221100200_child_protection_bucket.sql", "utf8")
    expect(bucket).toMatch(/'child-protection', 'child-protection', false/)
  })
})
