import { describe, it, expect, vi, beforeEach } from "vitest"
import { fakeSupabase, type Query } from "../security/fake-supabase"

const T1 = "11111111-1111-4111-8111-111111111111"
const ME = "22222222-2222-4222-8222-222222222222"
const CLASS = "55555555-5555-4555-8555-555555555555"
const K1 = "66666666-6666-4666-8666-666666666666"
const K2 = "77777777-7777-4777-8777-777777777777"
const PLAN = "88888888-8888-4888-8888-888888888888"

const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof import("../security/fake-supabase").fakeSupabase>,
  logFails: false,
  planLogs: 0,
  plan: null as null | Record<string, unknown>,
}))
vi.mock("@/lib/supabase-admin", () => ({ get supabaseAdmin() { return h.db } }))

import { KidHealthService, HealthConflictError, HealthNotFoundError } from "@/app/api/modules/kid_health/kid_health.service"
import { KidsRepository } from "@/app/api/modules/kids/kids.repository"

const allergy = (kid: string, severity: string, cat = "peanut") => ({ id: `a-${kid}-${severity}`, kid_id: kid, allergen: cat, allergen_category: cat, severity, has_epipen: false })

function resolve(q: Query) {
  if (q.table === "kid_health_access_log") return { data: null, error: h.logFails ? { message: "log insert failed" } : null }
  if (q.table === "kids" && q.eq.class_id) return { data: [
    { id: K1, firstname: "Mia", lastname: "Keller", date_of_birth: "2022-01-01" },
    { id: K2, firstname: "Leo", lastname: "Frei", date_of_birth: "2022-02-02" },
  ], error: null }
  if (q.table === "kids") return { data: [{ id: K1, firstname: "Mia", lastname: "Keller", date_of_birth: "2022-01-01", classes: { name: "Willow" } }, { id: K2, firstname: "Leo", lastname: "Frei", date_of_birth: "2022-02-02", classes: null }], error: null }
  if (q.table === "kid_allergies") return { data: [allergy(K1, "mild", "milk"), allergy(K1, "anaphylaxis")], error: null }
  if (q.table === "kid_medical_notes") return { data: [], error: null }
  if (q.table === "kid_medication_plans" && q.op === "select" && q.eq.id) return { data: h.plan, error: null }
  if (q.table === "kid_medication_plans") return { data: [], error: null }
  if (q.table === "kid_medication_logs" && q.op === "select" && q.columns === "id") return { data: null, error: null, count: h.planLogs }
  if (q.table === "kid_medication_logs") return { data: q.op === "select" ? [] : { id: "log1", ...(q.payload as object) }, error: null }
  throw new Error(`unexpected ${q.op} ${q.table}`)
}

beforeEach(() => {
  h.logFails = false
  h.planLogs = 0
  h.plan = { id: PLAN, kid_id: K1, end_date: null }
  h.db = fakeSupabase(resolve)
})
const viewer = { tenantId: T1, userId: ME }
const logRows = () => h.db.queries.filter((q) => q.table === "kid_health_access_log").flatMap((q) => q.payload as Record<string, unknown>[])

describe("KidHealthService.getRecord", () => {
  it("writes the 'view' access-log row before reading, scoped to tenant + child", async () => {
    const rec = await KidHealthService.getRecord(viewer, K1)
    expect(h.db.queries[0].table).toBe("kid_health_access_log")
    expect(logRows()).toEqual([{ tenant_id: T1, kid_id: K1, user_id: ME, action: "view", context: "profile" }])
    expect(rec.allergies.map((a) => a.severity)).toEqual(["anaphylaxis", "mild"])
    const read = h.db.queries.find((q) => q.table === "kid_allergies")
    expect(read?.eq).toEqual({ tenant_id: T1, kid_id: K1 })
  })
  it("fails closed: no log row → no health data read", async () => {
    h.logFails = true
    await expect(KidHealthService.getRecord(viewer, K1)).rejects.toThrow("log insert failed")
    expect(h.db.queries.some((q) => q.table === "kid_allergies")).toBe(false)
  })
})

describe("KidHealthService mutations", () => {
  it("logs 'edit' on create and stamps tenant + child server-side", async () => {
    h.db = fakeSupabase((q) => (q.table === "kid_allergies" ? { data: { id: "new", ...(q.payload as object) }, error: null } : resolve(q)))
    await KidHealthService.create(viewer, K1, "allergies", { allergen: "Peanuts", allergen_category: "peanut", severity: "severe", tenant_id: "evil", kid_id: "other" })
    expect(logRows()[0]).toMatchObject({ action: "edit", kid_id: K1 })
    const insert = h.db.queries.find((q) => q.table === "kid_allergies")
    expect(insert?.payload).toMatchObject({ tenant_id: T1, kid_id: K1 })
  })
  it("refuses to delete a medication plan that has administration records", async () => {
    h.planLogs = 2
    await expect(KidHealthService.remove(viewer, K1, "medications", PLAN)).rejects.toBeInstanceOf(HealthConflictError)
    expect(h.db.queries.some((q) => q.table === "kid_medication_plans" && q.op === "delete")).toBe(false)
  })
  it("a dose can only be recorded against this child's own, active plan, by the caller, witnessed by someone else", async () => {
    h.plan = null
    await expect(KidHealthService.create(viewer, K1, "medication-logs", { plan_id: PLAN, dose_given: "2 puffs" })).rejects.toBeInstanceOf(HealthNotFoundError)
    h.plan = { id: PLAN, kid_id: K1, end_date: "2020-01-01" }
    await expect(KidHealthService.create(viewer, K1, "medication-logs", { plan_id: PLAN, dose_given: "2 puffs" })).rejects.toThrow("ended")
    h.plan = { id: PLAN, kid_id: K1, end_date: null }
    await expect(KidHealthService.create(viewer, K1, "medication-logs", { plan_id: PLAN, dose_given: "2 puffs", witnessed_by_user_id: ME })).rejects.toThrow("witness")
    const row = await KidHealthService.create(viewer, K1, "medication-logs", { plan_id: PLAN, dose_given: "2 puffs" })
    expect(row).toMatchObject({ given_by_user_id: ME, kid_id: K1, tenant_id: T1 })
  })
  it("rejects a medication end date before the stored start date on PATCH", async () => {
    h.plan = { id: PLAN, kid_id: K1, start_date: "2026-12-10", end_date: null }
    await expect(KidHealthService.update(viewer, K1, "medications", PLAN, { end_date: "2026-12-01" })).rejects.toBeInstanceOf(HealthConflictError)
  })
})

describe("class-level health", () => {
  it("returns only children with records, anaphylaxis first, and logs exactly those children", async () => {
    const entries = await KidHealthService.getClassSummary(viewer, CLASS, "class_roster")
    expect(entries.map((e) => e.kid_id)).toEqual([K1])
    expect(logRows()).toEqual([{ tenant_id: T1, kid_id: K1, user_id: ME, action: "view", context: "class_roster" }])
  })
  it("the allergy sheet is logged as an export", async () => {
    await KidHealthService.getClassSummary(viewer, CLASS, "allergy_sheet")
    expect(logRows()[0]).toMatchObject({ action: "export", context: "allergy_sheet" })
  })
  it("menu counts read categories only (no names, no log)", async () => {
    h.db = fakeSupabase((q) => (q.table === "kid_allergies" ? { data: [{ kid_id: K1, allergen_category: "milk" }, { kid_id: K2, allergen_category: "milk" }, { kid_id: K2, allergen_category: "egg" }], error: null } : resolve(q)))
    const counts = await KidHealthService.countMenuMatches(T1, CLASS, [{ key: "a", categories: ["milk", "egg"] }, { key: "b", categories: [] }])
    expect(counts).toEqual({ a: 2, b: 0 })
    expect(h.db.queries.find((q) => q.table === "kid_allergies")?.columns).not.toMatch(/allergen,|reaction|action_plan/)
    expect(logRows()).toEqual([])
  })
  it("menu names are logged per child named", async () => {
    h.db = fakeSupabase((q) => (q.table === "kid_allergies" ? { data: [{ kid_id: K2, allergen_category: "egg" }], error: null } : resolve(q)))
    const names = await KidHealthService.getMenuMatchNames(viewer, CLASS, ["egg"])
    expect(names).toEqual([{ kid_id: K2, name: "Leo Frei", allergens: ["egg"] }])
    expect(logRows()).toEqual([{ tenant_id: T1, kid_id: K2, user_id: ME, action: "view", context: "menu" }])
  })
})

describe("health export", () => {
  it("logs one 'export' row per child included, before returning", async () => {
    const rows = await KidHealthService.exportAll(viewer)
    expect(new Set(rows.map((r) => r.child))).toEqual(new Set(["Mia Keller"]))
    expect(logRows()).toEqual([{ tenant_id: T1, kid_id: K1, user_id: ME, action: "export", context: "health_export" }])
  })
  it("no log → no export", async () => {
    h.logFails = true
    await expect(KidHealthService.exportAll(viewer)).rejects.toThrow()
  })
})

describe("kid queries never carry health columns", () => {
  it.each([
    ["findAll", () => KidsRepository.findAll(T1)],
    ["findKidsByClassId", () => KidsRepository.findKidsByClassId(T1, CLASS)],
    ["findById", () => KidsRepository.findById(K1, T1)],
    ["findProfile", () => KidsRepository.findProfile(K1, T1)],
  ])("%s uses an explicit column list without allergy/special", async (_n, call) => {
    h.db = fakeSupabase(() => ({ data: null, error: null }))
    await call()
    const q = h.db.queries[0]
    expect(q.columns).not.toMatch(/allergy|special|\*/)
    expect(q.eq.tenant_id).toBe(T1)
  })
})
