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
  if (q.table === "sensitive_data_access_log") return { data: null, error: h.logFails ? { message: "log insert failed" } : null }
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
// One sensitive_data_access_log row per access, listing the children whose data was returned.
const logRows = () => h.db.queries.filter((q) => q.table === "sensitive_data_access_log" && q.op === "insert").map((q) => q.payload as Record<string, unknown>)
const logRow = (action: string, context: string, subject_type: string, subject_id: string, kid_ids: string[]) =>
  ({ tenant_id: T1, user_id: ME, resource: "kid_health", action, context, subject_type, subject_id, kid_ids })

describe("KidHealthService.getRecord", () => {
  it("writes the 'view' access-log row before reading, scoped to tenant + child", async () => {
    const rec = await KidHealthService.getRecord(viewer, K1)
    expect(h.db.queries[0].table).toBe("sensitive_data_access_log")
    expect(logRows()).toEqual([logRow("view", "profile", "kid", K1, [K1])])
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
    expect(logRows()[0]).toMatchObject({ action: "edit", subject_type: "kid", subject_id: K1, kid_ids: [K1] })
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
    expect(logRows()).toEqual([logRow("view", "class_roster", "class", CLASS, [K1])])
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
    expect(logRows()).toEqual([logRow("view", "menu", "class", CLASS, [K2])])
  })
})

describe("health export", () => {
  it("logs one 'export' row listing every child included, before returning", async () => {
    const rows = await KidHealthService.exportAll(viewer)
    expect(new Set(rows.map((r) => r.child))).toEqual(new Set(["Mia Keller"]))
    expect(logRows()).toEqual([logRow("export", "health_export", "tenant", T1, [K1])])
  })
  it("no log → no export", async () => {
    h.logFails = true
    await expect(KidHealthService.exportAll(viewer)).rejects.toThrow()
  })
})

describe("converting an imported (legacy) note into an allergy", () => {
  const NOTE = "99999999-9999-4999-8999-999999999999"
  const ALLERGY = { allergen: "Peanuts", allergen_category: "peanut", severity: "anaphylaxis", has_epipen: true }
  const c = vi.hoisted(() => ({ note: null as null | Record<string, unknown>, noteDelete: "ok" as "ok" | "gone" | "error" }))
  beforeEach(() => {
    c.note = { id: NOTE, kid_id: K1, type: "legacy_allergy", title: "Imported from previous field", notes: "Peanuts!!" }
    c.noteDelete = "ok"
    h.db = fakeSupabase((q) => {
      if (q.table === "kid_medical_notes" && q.op === "select") return { data: c.note, error: null }
      if (q.table === "kid_medical_notes" && q.op === "delete") {
        if (c.noteDelete === "error") return { data: null, error: { message: "delete failed" } }
        return { data: c.noteDelete === "ok" ? [{ id: NOTE }] : [], error: null }
      }
      if (q.table === "kid_allergies" && q.op === "insert") return { data: { id: "new-allergy", ...(q.payload as object) }, error: null }
      if (q.table === "kid_allergies" && q.op === "delete") return { data: [{ id: "new-allergy" }], error: null }
      return resolve(q)
    })
  })
  const writes = (table: string, op: string) => h.db.queries.filter((q) => q.table === table && q.op === op)

  it("adds the allergy (tenant + child stamped server-side), removes the note, logs an edit", async () => {
    const allergy = await KidHealthService.convertLegacyNote(viewer, K1, NOTE, { ...ALLERGY, tenant_id: "evil" })
    expect(allergy).toMatchObject({ id: "new-allergy", tenant_id: T1, kid_id: K1, severity: "anaphylaxis", has_epipen: true })
    expect(writes("kid_medical_notes", "delete")[0].eq).toEqual({ tenant_id: T1, kid_id: K1, id: NOTE })
    expect(writes("kid_allergies", "delete")).toHaveLength(0)
    expect(logRows()).toEqual([logRow("edit", "profile", "kid", K1, [K1])])
  })
  it("also converts imported special-needs notes", async () => {
    c.note = { ...c.note, type: "legacy_special" }
    await expect(KidHealthService.convertLegacyNote(viewer, K1, NOTE, ALLERGY)).resolves.toMatchObject({ id: "new-allergy" })
  })
  it("never guesses: category and severity are required", async () => {
    await expect(KidHealthService.convertLegacyNote(viewer, K1, NOTE, { allergen: "Peanuts" })).rejects.toThrow()
    expect(writes("kid_allergies", "insert")).toHaveLength(0)
    expect(logRows()).toEqual([])
  })
  it("refuses regular notes and unknown notes, without writing anything", async () => {
    c.note = { ...c.note, type: "condition" }
    await expect(KidHealthService.convertLegacyNote(viewer, K1, NOTE, ALLERGY)).rejects.toBeInstanceOf(HealthConflictError)
    c.note = null
    await expect(KidHealthService.convertLegacyNote(viewer, K1, NOTE, ALLERGY)).rejects.toBeInstanceOf(HealthNotFoundError)
    expect(writes("kid_allergies", "insert")).toHaveLength(0)
  })
  it("takes the new allergy back out if the note can't be removed", async () => {
    c.noteDelete = "error"
    await expect(KidHealthService.convertLegacyNote(viewer, K1, NOTE, ALLERGY)).rejects.toThrow("delete failed")
    expect(writes("kid_allergies", "delete")[0].eq).toEqual({ tenant_id: T1, kid_id: K1, id: "new-allergy" })
  })
  it("takes the new allergy back out if the note was converted or deleted meanwhile", async () => {
    c.noteDelete = "gone"
    await expect(KidHealthService.convertLegacyNote(viewer, K1, NOTE, ALLERGY)).rejects.toThrow("already converted")
    expect(writes("kid_allergies", "delete")).toHaveLength(1)
  })
})

describe("diet lives only in kid_diet", () => {
  it("medical notes can't be created or edited as type 'dietary'", async () => {
    const { createMedicalNoteSchema, updateMedicalNoteSchema } = await import("@/app/api/modules/kid_health/kid_health.validation")
    expect(createMedicalNoteSchema.safeParse({ type: "dietary", title: "Gluten-free" }).success).toBe(false)
    expect(updateMedicalNoteSchema.safeParse({ type: "dietary" }).success).toBe(false)
    expect(createMedicalNoteSchema.safeParse({ type: "condition", title: "Coeliac" }).success).toBe(true)
  })
  it("the service has no unlogged path to medical notes", () => {
    expect(KidHealthService).not.toHaveProperty("getDietaryNotes")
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
