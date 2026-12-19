import { describe, it, expect, vi, beforeEach } from "vitest"
import { fakeSupabase, type Query } from "./fake-supabase"

const T1 = "11111111-1111-4111-8111-111111111111"
const ME = "22222222-2222-4222-8222-222222222222"
const MY_CLASS = "c-mine"
const FOREIGN_CLASS = "c-other-tenant"

const h = vi.hoisted(() => ({ level: "full", db: null as unknown as ReturnType<typeof import("./fake-supabase").fakeSupabase> }))

function resolve(q: Query) {
  if (q.table === "users") return { data: { role_id: "r1" }, error: null }
  if (q.table === "role_permissions") return { data: { level: h.level }, error: null }
  if (q.table === "classes") {
    // Only MY_CLASS exists in T1.
    return { data: q.eq.id === MY_CLASS && q.eq.tenant_id === T1 ? { id: MY_CLASS } : null, error: null }
  }
  throw new Error(`unexpected table ${q.table}`)
}

vi.mock("@/lib/supabase-admin", () => ({
  get supabaseAdmin() { return h.db },
}))
vi.mock("@/lib/permissions/ownership", () => ({ getOwnershipChecker: () => async () => true }))

import { can } from "@/lib/permissions/can"
import { RESOURCES, supportsOwnOnly } from "@/lib/permissions/resources"
import { DEFAULT_ROLES } from "@/lib/permissions/default-roles"

const session = { sub: ME, tenant_id: T1, email: "me@x.ch", role: "Admin", exp: 0 }

beforeEach(() => {
  h.level = "full"
  h.db = fakeSupabase(resolve)
})

describe("can(): classes from another tenant", () => {
  it.each(["classes", "attendance", "hub", "curriculum"] as const)("denies %s on a foreign class id even at full", async (resource) => {
    expect(await can(session, resource, "view", FOREIGN_CLASS)).toBe(false)
    expect(await can(session, resource, "view", MY_CLASS)).toBe(true)
  })

  it("denies class-scoped incidents ({ class_id }) on a foreign class", async () => {
    expect(await can(session, "incidents", "edit", { class_id: FOREIGN_CLASS })).toBe(false)
    expect(await can(session, "incidents", "edit", { class_id: MY_CLASS })).toBe(true)
  })

  it("looks the class up scoped to the caller's tenant", async () => {
    await can(session, "classes", "view", MY_CLASS)
    const classQuery = h.db.queries.find((q) => q.table === "classes")
    expect(classQuery?.eq).toEqual({ id: MY_CLASS, tenant_id: T1 })
  })

  it("doesn't treat a staff id as a class id", async () => {
    expect(await can(session, "staff", "full", "some-user-id")).toBe(true)
    expect(h.db.queries.some((q) => q.table === "classes")).toBe(false)
  })

  it("returns false at level none without any class lookup", async () => {
    h.level = "none"
    expect(await can(session, "classes", "view", MY_CLASS)).toBe(false)
    expect(h.db.queries.some((q) => q.table === "classes")).toBe(false)
  })
})

describe("kid_health permission resource", () => {
  it("is in the catalog (so it appears in the permission matrix) and offers own_only", () => {
    expect(RESOURCES.map((r) => r.key)).toContain("kid_health")
    expect(RESOURCES.map((r) => r.key)).not.toContain("health")
    expect(supportsOwnOnly("kid_health")).toBe(true)
  })
  it("has the agreed defaults on every system role", () => {
    const levels = Object.fromEntries(DEFAULT_ROLES.map((r) => [r.name, r.permissions.kid_health]))
    expect(levels).toEqual({ Owner: "full", Admin: "full", "Lead Teacher": "own_only", Assistant: "view", Staff: "none" })
  })
})
