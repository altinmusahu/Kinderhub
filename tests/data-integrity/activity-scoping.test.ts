import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"

// In-memory Supabase: each from(table) query applies eq / in / or(...) filters to h.tables
// and records them, so tests can assert both the result and the filters sent.
const h = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  calls: [] as { table: string; op: string; args: unknown[] }[],
}))

vi.mock("@/lib/supabase-admin", () => {
  function builder(table: string) {
    const preds: ((r: Record<string, unknown>) => boolean)[] = []
    let single = false
    let limit = Infinity
    const q: Record<string, unknown> = {}
    const rec = (op: string, args: unknown[]) => h.calls.push({ table, op, args })
    q.select = (...a: unknown[]) => { rec("select", a); return q }
    q.order = (...a: unknown[]) => { rec("order", a); return q }
    q.limit = (n: number) => { rec("limit", [n]); limit = n; return q }
    q.eq = (col: string, v: unknown) => { rec("eq", [col, v]); preds.push((r) => r[col] === v); return q }
    q.in = (col: string, vs: unknown[]) => { rec("in", [col, vs]); preds.push((r) => vs.includes(r[col])); return q }
    q.or = (expr: string) => {
      rec("or", [expr])
      const clauses = expr.split(/,(?![^(]*\))/).map((c) => {
        const [col, op, ...rest] = c.split(".")
        const val = rest.join(".")
        if (op === "eq") return (r: Record<string, unknown>) => r[col] === val
        const list = val.replace(/^\(|\)$/g, "").split(",")
        return (r: Record<string, unknown>) => list.includes(r[col] as string)
      })
      preds.push((r) => clauses.some((c) => c(r)))
      return q
    }
    q.maybeSingle = () => { single = true; return q }
    q.then = (resolve: (v: unknown) => void) => {
      const rows = (h.tables[table] ?? []).filter((r) => preds.every((p) => p(r))).slice(0, limit)
      resolve({ data: single ? rows[0] ?? null : rows, error: null })
    }
    return q
  }
  return { supabaseAdmin: { from: (t: string) => builder(t) } }
})

const session = vi.hoisted(() => ({ current: null as null | { sub: string; tenant_id: string; email: string; role: string; exp: number } }))
vi.mock("@/lib/get-tenant", () => ({
  getTenant: async () => { if (!session.current) throw new Error("Unauthorized"); return session.current },
}))
const perms = vi.hoisted(() => ({ allow: true }))
vi.mock("@/lib/permissions/can", () => ({ can: async () => perms.allow }))

import { ActivitiesRepository } from "@/app/api/modules/activities/activities.repository"
import { ActivitiesService } from "@/app/api/modules/activities/activities.service"
import { FamiliesRepository } from "@/app/api/modules/families/families.repository"
import { GET as familyActivity } from "@/app/api/families/[id]/activity/route"

const T1 = "11111111-1111-4111-8111-111111111111"
const T2 = "22222222-2222-4222-8222-222222222222"
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const FAM = id(1), OTHER_FAM = id(2), PARENT = id(3), KID = id(4), DOC_FAM = id(5), DOC_KID = id(6), DOC_PARENT = id(7), BILL = id(8)
const OTHER_KID = id(9), OTHER_DOC = id(10), STAFF = id(11)

const act = (n: number, tenant: string, entity: string | null, text: string) => ({
  id: id(100 + n), tenant_id: tenant, entity_id: entity, entity_type: "x", activity: text,
  executor_id: STAFF, created_at: `2026-12-${String(n).padStart(2, "0")}T10:00:00Z`, users: { name: "Ana", lastname: "Muster" },
})

beforeEach(() => {
  h.calls = []
  perms.allow = true
  session.current = { sub: STAFF, tenant_id: T1, email: "a@b.c", role: "Admin", exp: 0 }
  h.tables = {
    families: [{ id: FAM, tenant_id: T1 }, { id: OTHER_FAM, tenant_id: T1 }],
    parents: [{ id: PARENT, tenant_id: T1, family_id: FAM }],
    kids: [{ id: KID, tenant_id: T1, family_id: FAM }, { id: OTHER_KID, tenant_id: T1, family_id: OTHER_FAM }],
    documents: [
      { id: DOC_FAM, tenant_id: T1, family_id: FAM, kid_id: null, parent_id: null },
      { id: DOC_KID, tenant_id: T1, family_id: null, kid_id: KID, parent_id: null },
      { id: DOC_PARENT, tenant_id: T1, family_id: null, kid_id: null, parent_id: PARENT },
      { id: OTHER_DOC, tenant_id: T1, family_id: null, kid_id: OTHER_KID, parent_id: null },
    ],
    // billing.tenant_id since 20261219130500; the T2 row proves the query filters on it.
    billing: [{ id: BILL, tenant_id: T1, family_id: FAM }, { id: id(12), tenant_id: T2, family_id: FAM }],
    activities: [
      act(1, T1, FAM, "Family added"),
      act(2, T1, PARENT, "Parent updated"),
      act(3, T1, KID, "Child enrolled"),
      act(4, T1, DOC_KID, "Document added"),
      act(5, T1, BILL, "Billing record updated"),
      act(6, T1, OTHER_KID, "Other family's child"),
      act(7, T1, STAFF, "Staff updated"),
      act(8, T1, null, "Legacy row without entity"),
      act(9, T2, KID, "Same id, other tenant"),
    ],
  }
})

describe("ActivitiesRepository.findByEntityIds", () => {
  it("filters by tenant and entity ids in the query, newest first", async () => {
    const rows = await ActivitiesRepository.findByEntityIds(T1, [KID, PARENT])
    expect(rows.map((r) => r.activity).sort()).toEqual(["Child enrolled", "Parent updated"])
    expect(h.calls).toContainEqual({ table: "activities", op: "eq", args: ["tenant_id", T1] })
    expect(h.calls).toContainEqual({ table: "activities", op: "in", args: ["entity_id", [KID, PARENT]] })
    expect(h.calls).toContainEqual({ table: "activities", op: "order", args: ["created_at", { ascending: false }] })
    expect(rows[0]).toMatchObject({ executor_name: "Ana", executor_lastname: "Muster", entity_id: expect.any(String) })
  })

  it("doesn't query at all for an empty id list", async () => {
    expect(await ActivitiesRepository.findByEntityIds(T1, [])).toEqual([])
    expect(h.calls).toEqual([])
  })
})

describe("ActivitiesService.getForEntities", () => {
  it("rejects non-uuid ids instead of passing them into a filter", async () => {
    await expect(ActivitiesService.getForEntities(T1, ["1) or (true"])).rejects.toThrow()
  })
})

describe("FamiliesRepository.findActivityEntityIds", () => {
  it("collects the family, its parents, kids, their documents and billing records", async () => {
    const ids = await FamiliesRepository.findActivityEntityIds(FAM, T1)
    expect(new Set(ids)).toEqual(new Set([FAM, PARENT, KID, DOC_FAM, DOC_KID, DOC_PARENT, BILL]))
    expect(ids).not.toContain(OTHER_DOC)
  })
  it("returns null for a family in another tenant", async () => {
    expect(await FamiliesRepository.findActivityEntityIds(FAM, T2)).toBeNull()
  })
})

describe("GET /api/families/:id/activity", () => {
  const call = (famId: string) => familyActivity(new NextRequest(`http://x/api/families/${famId}/activity`), { params: Promise.resolve({ id: famId }) })

  it("returns only this family's activity — not the tenant feed, other families, or other tenants", async () => {
    const res = await call(FAM)
    expect(res.status).toBe(200)
    const body = (await res.json()) as { activity: string }[]
    expect(body.map((a) => a.activity).sort()).toEqual(
      ["Billing record updated", "Child enrolled", "Document added", "Family added", "Parent updated"],
    )
  })

  it("404s for another tenant's family and 403s without families:view", async () => {
    session.current = { ...session.current!, tenant_id: T2 }
    expect((await call(FAM)).status).toBe(404)
    session.current = { ...session.current!, tenant_id: T1 }
    perms.allow = false
    expect((await call(FAM)).status).toBe(403)
  })
})
