import { describe, it, expect, vi, beforeEach } from "vitest"

const h = vi.hoisted(() => ({
  level: "none" as string,
  canResult: {} as Record<string, boolean>,
  ownClass: false,
  owner: null as null | { is_owner_role: boolean; tenant_id: string },
}))
vi.mock("@/lib/supabase-admin", () => ({
  supabaseAdmin: {
    from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: h.owner ? { role: h.owner } : null, error: null }) }) }) }) }),
  },
}))
vi.mock("@/lib/permissions/can", () => ({
  getMyPermissionLevel: async () => h.level,
  can: async (_s: unknown, resource: string, action: string) => h.canResult[`${resource}:${action}`] ?? false,
}))
vi.mock("@/lib/permissions/ownership", () => ({
  isKidInOwnClass: async () => h.ownClass,
  isClassLeadOrAssistant: async () => h.ownClass,
}))

import { canViewKid, classHealthAccess, isOwner, kidHealthAccess } from "@/lib/permissions/kid-access"

const T1 = "11111111-1111-4111-8111-111111111111"
const session = { sub: "u1", tenant_id: T1, email: "x@y.ch", role: "x", exp: 0 }
const kid = { id: "k1", family_id: "f1", class_id: "c1" }

beforeEach(() => { h.level = "none"; h.canResult = {}; h.ownClass = false; h.owner = null })

describe("kidHealthAccess", () => {
  it("none → nothing, even for a child in your own class", async () => {
    h.ownClass = true
    h.canResult = { "families:view": true, "classes:view": true }
    expect(await kidHealthAccess(session, kid)).toEqual({ view: false, edit: false, full: false })
  })
  it("full (Owner/Admin) → everything incl. access log", async () => {
    h.level = "full"
    expect(await kidHealthAccess(session, kid)).toEqual({ view: true, edit: true, full: true })
  })
  it("own_only (Lead Teacher) → view + edit only for children in their own classes", async () => {
    h.level = "own_only"
    expect(await kidHealthAccess(session, kid)).toEqual({ view: false, edit: false, full: false })
    h.ownClass = true
    expect(await kidHealthAccess(session, kid)).toEqual({ view: true, edit: true, full: false })
  })
  it("view (Assistant) → view only, and only children they can otherwise see", async () => {
    h.level = "view"
    expect((await kidHealthAccess(session, kid)).view).toBe(false)
    h.canResult = { "classes:view": true }
    expect(await kidHealthAccess(session, kid)).toEqual({ view: true, edit: false, full: false })
  })
  it("edit → view + edit for visible children, never the access log", async () => {
    h.level = "edit"
    h.canResult = { "families:view": true }
    expect(await kidHealthAccess(session, kid)).toEqual({ view: true, edit: true, full: false })
  })
})

describe("classHealthAccess", () => {
  it("own_only only for classes the caller leads or assists", async () => {
    h.level = "own_only"
    expect((await classHealthAccess(session, "c1")).view).toBe(false)
    h.ownClass = true
    expect((await classHealthAccess(session, "c1")).view).toBe(true)
  })
  it("view needs class visibility", async () => {
    h.level = "view"
    expect((await classHealthAccess(session, "c1")).view).toBe(false)
    h.canResult = { "classes:view": true }
    expect(await classHealthAccess(session, "c1")).toEqual({ view: true, edit: false, full: false })
  })
})

describe("canViewKid / isOwner", () => {
  it("through the family or through the class", async () => {
    expect(await canViewKid(session, kid)).toBe(false)
    h.canResult = { "classes:view": true }
    expect(await canViewKid(session, kid)).toBe(true)
    expect(await canViewKid(session, { ...kid, class_id: null })).toBe(false)
  })
  it("Owner role of the caller's own tenant only", async () => {
    expect(await isOwner(session)).toBe(false)
    h.owner = { is_owner_role: true, tenant_id: "other-tenant" }
    expect(await isOwner(session)).toBe(false)
    h.owner = { is_owner_role: true, tenant_id: T1 }
    expect(await isOwner(session)).toBe(true)
  })
})
