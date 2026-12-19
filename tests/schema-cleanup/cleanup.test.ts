import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"
import { fakeSupabase, type Query } from "../security/fake-supabase"

const T1 = "11111111-1111-4111-8111-111111111111"
const ME = "22222222-2222-4222-8222-222222222222"
const KID = "66666666-6666-4666-8666-666666666666"
const OTHER_KID = "66666666-6666-4666-8666-666666666667"
const CLASS = "55555555-5555-4555-8555-555555555555"
const ITEM = "77777777-7777-4777-8777-777777777777"
const FAM = "44444444-4444-4444-8444-444444444444"

const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof import("../security/fake-supabase").fakeSupabase>,
  resolve: null as null | ((q: import("../security/fake-supabase").Query) => { data: unknown; error: null | { message: string } }),
}))
vi.mock("@/lib/supabase-admin", () => ({ get supabaseAdmin() { return h.db } }))
const logActivity = vi.hoisted(() => vi.fn())
vi.mock("@/lib/log-activity", () => ({ logActivity }))
vi.mock("@/lib/get-tenant", () => ({ getTenant: async () => ({ sub: ME, tenant_id: T1, email: "a@b.c", role: "x", exp: 0 }) }))
vi.mock("@/lib/permissions/can", () => ({ can: async () => true, hasAnyAccess: async () => true }))

import { SensitiveAccessService } from "@/app/api/modules/sensitive_access/sensitive_access.service"
import { createMedicalNoteSchema, medicalNoteTypeSchema, updateMedicalNoteSchema } from "@/app/api/modules/kid_health/kid_health.validation"
import { isLegacyNoteType } from "@/lib/kid-health"
import { FamilyChecklistProgressService, ChecklistNotFoundError } from "@/app/api/modules/family_checklist_progress/family_checklist_progress.service"
import { PUT as putChecklist } from "@/app/api/classes/[id]/checklist/progress/route"
import { POST as createParent } from "@/app/api/parents/route"

beforeEach(() => {
  vi.clearAllMocks()
  h.db = fakeSupabase((q) => (h.resolve ? h.resolve(q) : { data: null, error: null }))
  h.resolve = null
})
const req = (method: string, body: unknown) =>
  new NextRequest("http://x/api", { method, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } })

describe("SensitiveAccessService — the one access-log helper", () => {
  const input = { tenantId: T1, userId: ME, resource: "kid_health" as const, action: "view" as const, context: "class_roster" as const, subjectType: "class" as const, subjectId: CLASS, kidIds: [KID, KID, OTHER_KID] }

  it("writes one sensitive_data_access_log row with action, subject and the (deduplicated) children", async () => {
    await SensitiveAccessService.record(input)
    const writes = h.db.queries.filter((q) => q.op === "insert")
    expect(writes.map((q) => q.table)).toEqual(["sensitive_data_access_log"])
    expect(writes[0].payload).toEqual({ tenant_id: T1, user_id: ME, resource: "kid_health", action: "view", context: "class_roster", subject_type: "class", subject_id: CLASS, kid_ids: [KID, OTHER_KID] })
  })
  it("writes nothing when no child's data was returned", async () => {
    await SensitiveAccessService.record({ ...input, kidIds: [] })
    expect(h.db.queries).toEqual([])
  })
  it("rejects unknown actions/contexts/resources instead of logging them", async () => {
    await expect(SensitiveAccessService.record({ ...input, action: "peek" as never })).rejects.toThrow()
    await expect(SensitiveAccessService.record({ ...input, resource: "health" as never })).rejects.toThrow()
    expect(h.db.queries).toEqual([])
  })
  it("a failed write throws, so callers fail closed", async () => {
    h.resolve = () => ({ data: null, error: { message: "insert failed" } })
    await expect(SensitiveAccessService.record(input)).rejects.toThrow("insert failed")
  })
  it("a child's log reads sensitive_data_access_log by tenant + kid_ids", async () => {
    h.resolve = () => ({ data: [], error: null })
    await SensitiveAccessService.listForKid(T1, KID)
    expect(h.db.queries[0]).toMatchObject({ table: "sensitive_data_access_log", eq: { tenant_id: T1 }, contains: { kid_ids: [KID] } })
  })
})

describe("kid_medical_notes.type", () => {
  it("stored values: the three regular types plus the two imported ones", () => {
    for (const t of ["condition", "dietary", "other", "legacy_allergy", "legacy_special"]) expect(medicalNoteTypeSchema.parse(t)).toBe(t)
    expect(() => medicalNoteTypeSchema.parse("allergy")).toThrow()
    expect(isLegacyNoteType("legacy_special")).toBe(true)
    expect(isLegacyNoteType("dietary")).toBe(false)
  })
  it("staff can't create or re-tag notes as imported ones", () => {
    expect(() => createMedicalNoteSchema.parse({ type: "legacy_allergy", title: "x" })).toThrow()
    expect(() => updateMedicalNoteSchema.parse({ type: "legacy_special" })).toThrow()
    expect(updateMedicalNoteSchema.parse({ type: "condition" })).toEqual({ type: "condition" })
  })
})

describe("family_checklist_progress — tenant scoped", () => {
  beforeEach(() => {
    h.resolve = (q: Query) => {
      if (q.table === "class_checklist_items") return { data: [{ id: ITEM, item_name: "Sun cream", is_mandatory: true, applies_to: "All children" }], error: null }
      if (q.table === "kids") return { data: [{ id: KID, firstname: "Mia", lastname: "Keller" }], error: null }
      if (q.table === "family_checklist_progress" && q.op === "select") return { data: null, error: null }
      if (q.table === "family_checklist_progress") return { data: { id: "p1", ...(q.payload as object[])[0] }, error: null }
      throw new Error(`unexpected ${q.table}`)
    }
  })
  it("writes tenant_id and looks the row up inside the tenant", async () => {
    const res = await putChecklist(req("PUT", { kid_id: KID, checklist_item_id: ITEM, is_checked: true }), { params: Promise.resolve({ id: CLASS }) })
    expect(res.status).toBe(200)
    const find = h.db.queries.find((q) => q.table === "family_checklist_progress" && q.op === "select")
    expect(find?.eq).toEqual({ tenant_id: T1, kid_id: KID, checklist_item_id: ITEM })
    const insert = h.db.queries.find((q) => q.table === "family_checklist_progress" && q.op === "insert")
    expect((insert?.payload as Record<string, unknown>[])[0]).toMatchObject({ tenant_id: T1, kid_id: KID, checklist_item_id: ITEM, is_checked: true })
    expect(logActivity).toHaveBeenCalledWith(expect.anything(), "updated", "Checklist progress", "Mia Keller", { id: KID })
  })
  it("404 for a child or item that isn't in this class — nothing written", async () => {
    const res = await putChecklist(req("PUT", { kid_id: OTHER_KID, checklist_item_id: ITEM, is_checked: true }), { params: Promise.resolve({ id: CLASS }) })
    expect(res.status).toBe(404)
    await expect(FamilyChecklistProgressService.upsert(CLASS, { tenant_id: T1, kid_id: KID, checklist_item_id: "nope", is_checked: true })).rejects.toBeInstanceOf(ChecklistNotFoundError)
    expect(h.db.queries.some((q) => q.table === "family_checklist_progress")).toBe(false)
  })
  it("progress reads are tenant scoped", async () => {
    await FamilyChecklistProgressService.getProgressForClass(T1, CLASS)
    expect(h.db.queries.find((q) => q.table === "family_checklist_progress")?.eq).toEqual({ tenant_id: T1 })
  })
})

describe("POST /api/parents", () => {
  it("never writes the old custody-file flag", async () => {
    h.resolve = (q) => ({ data: { id: "p1", ...(q.payload as object) }, error: null })
    const res = await createParent(req("POST", { family_id: FAM, firstname: "Lea", lastname: "Keller", date_of_birth: "1990-01-01", has_legal_custody: true, has_legal_custody_file_uploaded: true }))
    expect(res.status).toBe(201)
    const insert = h.db.queries.find((q) => q.table === "parents" && q.op === "insert")
    expect(insert?.payload).toMatchObject({ tenant_id: T1, has_legal_custody: true, personal_number: null })
    expect(insert?.payload).not.toHaveProperty("has_legal_custody_file_uploaded")
  })
})
