import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"
import { fakeSupabase, type Query } from "./fake-supabase"

const T1 = "11111111-1111-4111-8111-111111111111"
const ME = "22222222-2222-4222-8222-222222222222"
const OTHER = "33333333-3333-4333-8333-333333333333"
const FAMILY = "44444444-4444-4444-8444-444444444444"

type Level = "none" | "view" | "edit" | "full" | "own_only"
const h = vi.hoisted(() => ({
  perms: {} as Record<string, Level>,
  db: null as unknown as ReturnType<typeof import("./fake-supabase").fakeSupabase>,
  familyInTenant: true,
  exported: [] as { id: string }[][],
}))

vi.mock("@/lib/supabase-admin", () => ({ get supabaseAdmin() { return h.db } }))
const logActivity = vi.hoisted(() => vi.fn())
vi.mock("@/lib/log-activity", () => ({ logActivity }))
vi.mock("@/lib/get-tenant", () => ({ getTenant: async () => ({ sub: ME, tenant_id: T1, email: "me@x.ch", role: "x", exp: 0 }) }))
vi.mock("@/lib/permissions/can", () => {
  const level = (r: string) => h.perms[r] ?? "none"
  return {
    getMyPermissionLevel: async (_s: unknown, r: string) => level(r),
    hasAnyAccess: async (_s: unknown, r: string) => level(r) !== "none",
    can: async (s: { sub: string }, r: string, action: string, id?: unknown) => {
      const l = level(r)
      if (l === "full") return true
      if (l === "edit") return action !== "full"
      if (l === "view") return action === "view"
      if (l === "own_only") return action !== "full" && id === s.sub
      return false
    },
  }
})
const users = vi.hoisted(() => ({
  getById: vi.fn(),
  delete: vi.fn(),
  getUsersWithWorkTrackingAndDepartment: vi.fn(),
  getAhvNumbers: vi.fn(),
}))
vi.mock("@/app/api/modules/user/user.service", async (orig) => {
  const real = await orig<typeof import("@/app/api/modules/user/user.service")>()
  return { ...real, UserService: users }
})
const salaries = vi.hoisted(() => ({ getByUser: vi.fn() }))
vi.mock("@/app/api/modules/salary_tracking/salary_tracking.service", () => ({ SalaryTrackingService: salaries }))
vi.mock("@/lib/excel-export", () => ({
  exportToExcelBuffer: async (rows: { id: string }[]) => { h.exported.push(rows); return Buffer.from("") },
}))

import { DELETE as deleteUser, PATCH as patchUser } from "@/app/api/users/[id]/route"
import { GET as getSalary } from "@/app/api/users/[id]/salary/route"
import { GET as exportStaff } from "@/app/api/users/export/route"
import { GET as listFamilyDocs, DELETE as deleteFamilyDoc } from "@/app/api/families/[id]/documents/route"
import { POST as createKid } from "@/app/api/kids/route"

const req = (method: string, body?: unknown) =>
  new NextRequest("http://x/api", { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "Content-Type": "application/json" } })
const idParams = (id: string) => ({ params: Promise.resolve({ id }) })

function resolve(q: Query) {
  if (q.table === "sensitive_data_access_log" && q.op === "insert") return { data: null, error: null }
  if (q.table === "families") return { data: h.familyInTenant && q.eq.tenant_id === T1 ? { id: FAMILY } : null, error: null }
  if (q.table === "documents" && q.op === "select" && q.eq.id) return { data: { id: q.eq.id, file_url: `${FAMILY}/a.pdf` }, error: null }
  if (q.table === "documents") return { data: [], error: null }
  if (q.table === "kids" && q.op === "insert") return { data: { id: "k-new" }, error: null }
  throw new Error(`unexpected ${q.op} on ${q.table}`)
}

beforeEach(() => {
  vi.clearAllMocks()
  h.perms = {}
  h.familyInTenant = true
  h.exported = []
  h.db = fakeSupabase(resolve)
  users.getById.mockResolvedValue({ user: { id: OTHER, name: "Ana", lastname: "Rossi" }, salary: null })
  users.delete.mockResolvedValue(undefined)
  users.getAhvNumbers.mockResolvedValue(new Map())
  users.getUsersWithWorkTrackingAndDepartment.mockResolvedValue([{ id: ME, created_at: "2026-01-01" }, { id: OTHER, created_at: "2026-01-01" }])
  salaries.getByUser.mockResolvedValue([{ id: "s1", salary: 520000 }])
})

describe("DELETE /api/users/:id", () => {
  it("403 without staff: full, and nothing is deleted", async () => {
    h.perms.staff = "edit"
    const res = await deleteUser(req("DELETE"), idParams(OTHER))
    expect(res.status).toBe(403)
    expect(users.delete).not.toHaveBeenCalled()
  })
  it("refuses to delete your own account", async () => {
    h.perms.staff = "full"
    const res = await deleteUser(req("DELETE"), idParams(ME))
    expect(res.status).toBe(400)
    expect(users.delete).not.toHaveBeenCalled()
  })
  it("deletes within the tenant and logs it", async () => {
    h.perms.staff = "full"
    const res = await deleteUser(req("DELETE"), idParams(OTHER))
    expect(res.status).toBe(204)
    expect(users.delete).toHaveBeenCalledWith(OTHER, T1)
    expect(logActivity).toHaveBeenCalledWith(expect.anything(), "deleted", "Staff", "Ana Rossi", { id: OTHER })
  })
})

describe("PATCH /api/users/:id", () => {
  it("403 when editing someone else's profile with view access", async () => {
    h.perms.staff = "view"
    const res = await patchUser(req("PATCH", { name: "X" }), idParams(OTHER))
    expect(res.status).toBe(403)
  })
})

describe("GET /api/users/:id/salary", () => {
  it("403 even for staff managers without payroll access", async () => {
    h.perms.staff = "full"
    const res = await getSalary(req("GET"), idParams(OTHER))
    expect(res.status).toBe(403)
    expect(salaries.getByUser).not.toHaveBeenCalled()
  })
  it("lets anyone see their own salary", async () => {
    h.perms.staff = "own_only"
    const res = await getSalary(req("GET"), idParams(ME))
    expect(res.status).toBe(200)
  })
  it("lets payroll authority see anyone's", async () => {
    h.perms.payroll = "view"
    expect((await getSalary(req("GET"), idParams(OTHER))).status).toBe(200)
    expect(h.db.queries.find(q => q.table === "sensitive_data_access_log")?.payload).toMatchObject({
      tenant_id: T1, user_id: ME, user_ids: [OTHER], resource: "payroll", action: "view",
    })
  })
})

describe("GET /api/users/export", () => {
  it("403 without any staff access", async () => {
    const res = await exportStaff()
    expect(res.status).toBe(403)
    expect(h.exported).toHaveLength(0)
  })
  it("own_only exports only the caller's own row", async () => {
    h.perms.staff = "own_only"
    expect((await exportStaff()).status).toBe(200)
    expect(h.exported[0].map((r) => r.id)).toEqual([ME])
  })
  it("view exports the whole directory", async () => {
    h.perms.staff = "view"
    await exportStaff()
    expect(h.exported[0].map((r) => r.id)).toEqual([ME, OTHER])
  })
})

describe("/api/families/:id/documents", () => {
  it("GET 404s for a family outside the caller's tenant (even at full)", async () => {
    h.perms.documents = "full"
    h.familyInTenant = false
    const res = await listFamilyDocs(req("GET"), idParams(FAMILY))
    expect(res.status).toBe(404)
    expect(h.db.queries.some((q) => q.table === "documents")).toBe(false)
  })
  it("GET 403 without documents access", async () => {
    const res = await listFamilyDocs(req("GET"), idParams(FAMILY))
    expect(res.status).toBe(403)
  })
  it("GET reads documents scoped to the tenant", async () => {
    h.perms.documents = "view"
    expect((await listFamilyDocs(req("GET"), idParams(FAMILY))).status).toBe(200)
    const q = h.db.queries.find((x) => x.table === "documents")
    expect(q?.eq).toMatchObject({ tenant_id: T1, family_id: FAMILY })
  })
  it("DELETE removes the stored file of the tenant's row, never a client-supplied path", async () => {
    h.perms.documents = "full"
    const res = await deleteFamilyDoc(req("DELETE", { documentId: "d1", storagePath: "other-tenant/secret.pdf" }), idParams(FAMILY))
    expect(res.status).toBe(204)
    const del = h.db.queries.find((x) => x.table === "documents" && x.op === "delete")
    expect(del?.eq).toEqual({ id: "d1", tenant_id: T1 })
    expect(logActivity).toHaveBeenCalledWith(expect.anything(), "deleted", "Document", "a.pdf", { id: "d1" })
  })
})

describe("POST /api/kids — no health fields", () => {
  const kid = { family_id: FAMILY, firstname: "Mia", lastname: "Keller", date_of_birth: "2023-04-02", gender: "Female" }
  it("ignores allergy/special in the body and never writes or echoes health columns", async () => {
    h.perms = { families: "edit" }
    const res = await createKid(req("POST", { ...kid, allergy: "Peanuts", special: "Asthma" }))
    expect(res.status).toBe(201)
    const insert = h.db.queries.find((q) => q.table === "kids")
    expect(insert?.payload).not.toHaveProperty("allergy")
    expect(insert?.payload).not.toHaveProperty("special")
    expect(insert?.columns).not.toMatch(/allergy|special|\*/)
  })
})
