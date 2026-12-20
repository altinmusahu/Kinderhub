import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"
import { fakeSupabase, type Query } from "../security/fake-supabase"

const T1 = "11111111-1111-4111-8111-111111111111"
const ME = "22222222-2222-4222-8222-222222222222"
const KID = "66666666-6666-4666-8666-666666666666"
const CLASS = "55555555-5555-4555-8555-555555555555"
const FAMILY = "44444444-4444-4444-8444-444444444444"
const MOM = "99999999-9999-4999-8999-999999999991"
const DAD = "99999999-9999-4999-8999-999999999992"
const NANNY = "99999999-9999-4999-8999-999999999993"

type Access = { view: boolean; edit: boolean; full: boolean }
const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof import("../security/fake-supabase").fakeSupabase>,
  health: { view: false, edit: false, full: false } as Access,
  classHealth: { view: false, edit: false, full: false } as Access,
  careEdit: false,
  viewKid: true,
  owner: false,
  can: {} as Record<string, boolean>,
  levels: {} as Record<string, string>,
  kidInTenant: true,
  restrictions: [] as Record<string, unknown>[],
  pickups: [] as Record<string, unknown>[],
}))

vi.mock("@/lib/supabase-admin", () => ({ get supabaseAdmin() { return h.db } }))
const logActivity = vi.hoisted(() => vi.fn())
vi.mock("@/lib/log-activity", () => ({ logActivity }))
vi.mock("@/lib/get-tenant", () => ({ getTenant: async () => ({ sub: ME, tenant_id: T1, email: "me@x.ch", role: "x", exp: 0 }) }))
vi.mock("@/lib/permissions/kid-access", () => ({
  kidHealthAccess: async () => h.health,
  classHealthAccess: async () => h.classHealth,
  canEditKidCare: async () => h.careEdit,
  canViewKid: async () => h.viewKid,
  isOwner: async () => h.owner,
}))
vi.mock("@/lib/permissions/can", () => ({
  can: async (_s: unknown, r: string, a: string) => h.can[`${r}:${a}`] ?? false,
  getMyPermissionLevel: async (_s: unknown, r: string) => h.levels[r] ?? "none",
}))
vi.mock("@/lib/permissions/ownership", () => ({ ownFamilyIds: async () => [FAMILY] }))

import { GET as getHealth } from "@/app/api/children/[id]/health/route"
import { POST as createHealth } from "@/app/api/children/[id]/health/[entity]/route"
import { DELETE as deleteHealth } from "@/app/api/children/[id]/health/[entity]/[itemId]/route"
import { GET as getAccessLog } from "@/app/api/children/[id]/health/access-log/route"
import { POST as convertNote } from "@/app/api/children/[id]/health/[entity]/[itemId]/convert/route"
import { GET as getCare } from "@/app/api/children/[id]/care/route"
import { POST as createCare } from "@/app/api/children/[id]/care/[entity]/route"
import { PUT as putDiet } from "@/app/api/children/[id]/diet/route"
import { PUT as putAttendance } from "@/app/api/classes/[id]/attendance/[date]/route"
import { GET as getPickupOptions } from "@/app/api/classes/[id]/attendance/pickup-options/route"
import { GET as getMenuNames } from "@/app/api/classes/[id]/menus/allergens/route"
import { GET as healthExport } from "@/app/api/children/health-export/route"
import { GET as childrenExport } from "@/app/api/children/export/route"

const req = (method: string, body?: unknown, url = "http://x/api") =>
  new NextRequest(url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "Content-Type": "application/json" } })
// Every child route gets the same param bag; unused keys are ignored by the handler.
const kidParams = (extra: { entity?: string; itemId?: string } = {}) => ({ params: Promise.resolve({ id: KID, entity: "", itemId: "", ...extra }) })
const allergy = { allergen: "Peanuts", allergen_category: "peanut", severity: "anaphylaxis" }
const logged = () => h.db.queries.filter((q) => q.table === "sensitive_data_access_log" && q.op === "insert").map((q) => q.payload as Record<string, unknown>)

function resolve(q: Query) {
  if (q.table === "kids" && q.eq.id) return { data: h.kidInTenant && q.eq.tenant_id === T1 ? { id: KID, family_id: FAMILY, class_id: CLASS, firstname: "Mia", lastname: "Keller" } : null, error: null }
  if (q.table === "kids" && q.eq.class_id) return { data: [{ id: KID, firstname: "Mia", lastname: "Keller", date_of_birth: "2022-01-01" }], error: null }
  if (q.table === "kids") return { data: [{ id: KID, firstname: "Mia", lastname: "Keller", date_of_birth: "2022-01-01", gender: "Girl", personal_number: null, classes: { name: "Willow" }, families: { name: "Keller" } }], error: null }
  if (q.table === "sensitive_data_access_log") return { data: q.op === "select" ? [{ id: "l1", user_id: ME, resource: "kid_health", action: "view", context: "profile", subject_type: "kid", created_at: "2026-12-19T08:00:00Z", users: { name: "Ana", lastname: "Muster" } }] : null, error: null }
  if (q.table === "kid_allergies" && q.op === "insert") return { data: { id: "a1", ...(q.payload as object) }, error: null }
  if (q.table === "kid_allergies") return { data: [{ id: "a1", kid_id: KID, allergen: "Peanuts", allergen_category: "peanut", severity: "anaphylaxis" }], error: null }
  if (q.table === "kid_medical_notes" && q.op === "select" && q.eq.id) return { data: { id: q.eq.id, kid_id: KID, type: "legacy_allergy", title: "Imported from previous field", notes: "Peanuts" }, error: null }
  if (q.table === "kid_medical_notes" && q.op === "delete") return { data: [{ id: q.eq.id }], error: null }
  if (q.table === "kid_allergies" && q.op === "delete") return { data: [{ id: q.eq.id }], error: null }
  if (["kid_medical_notes", "kid_medication_plans", "kid_medication_logs", "kid_emergency_contacts"].includes(q.table)) return { data: [], error: null }
  if (q.table === "kid_pickup_restrictions" && q.op === "insert") return { data: { id: "r1", ...(q.payload as object) }, error: null }
  if (q.table === "kid_pickup_restrictions") return { data: h.restrictions, error: null }
  if (q.table === "kid_authorised_pickups") return { data: h.pickups, error: null }
  if (q.table === "parents") return { data: [
    { id: MOM, firstname: "Lea", lastname: "Keller", phone_number: null, pick_up: true, has_legal_custody: true },
    { id: DAD, firstname: "Tom", lastname: "Keller", phone_number: null, pick_up: true, has_legal_custody: false },
  ], error: null }
  if (q.table === "kid_attendance" && q.op === "select" && !q.eq.id) return { data: null, error: null }
  if (q.table === "kid_attendance") return { data: { id: "att1", kid_id: KID, ...(q.payload as object) }, error: null }
  if (q.table === "class_menus") return { data: { id: "m1", allergen_categories: ["peanut"] }, error: null }
  if (q.table === "kid_diet") return { data: q.op === "select" ? null : { preferences: ["vegetarian"], notes: null, updated_at: "x" }, error: null }
  throw new Error(`unexpected ${q.op} ${q.table}`)
}

beforeEach(() => {
  vi.clearAllMocks()
  h.db = fakeSupabase(resolve)
  h.health = { view: false, edit: false, full: false }
  h.classHealth = { view: false, edit: false, full: false }
  h.careEdit = false
  h.viewKid = true
  h.owner = false
  h.can = {}
  h.levels = {}
  h.kidInTenant = true
  h.restrictions = []
  h.pickups = []
})

describe("Health tab API", () => {
  it("404 for a child of another tenant, before any permission or log", async () => {
    h.kidInTenant = false
    h.health = { view: true, edit: true, full: true }
    expect((await getHealth(req("GET"), kidParams())).status).toBe(404)
    expect(logged()).toEqual([])
  })
  it("403 without kid_health view, and nothing is logged or read", async () => {
    const res = await getHealth(req("GET"), kidParams())
    expect(res.status).toBe(403)
    expect(logged()).toEqual([])
    expect(h.db.queries.some((q) => q.table === "kid_allergies")).toBe(false)
  })
  it("200 with view, and writes a 'view' access-log row", async () => {
    h.health = { view: true, edit: false, full: false }
    const res = await getHealth(req("GET"), kidParams())
    expect(res.status).toBe(200)
    expect(logged()).toEqual([{ tenant_id: T1, user_id: ME, resource: "kid_health", action: "view", context: "profile", subject_type: "kid", subject_id: KID, kid_ids: [KID] }])
  })
  it("view can't create (403); edit can (201) and the activity entry names only the child", async () => {
    h.health = { view: true, edit: false, full: false }
    expect((await createHealth(req("POST", allergy), kidParams({ entity: "allergies" }))).status).toBe(403)
    h.health = { view: true, edit: true, full: false }
    const res = await createHealth(req("POST", allergy), kidParams({ entity: "allergies" }))
    expect(res.status).toBe(201)
    expect(logActivity).toHaveBeenCalledWith(expect.anything(), "added", "Health record", "Mia Keller", { id: KID })
    expect(JSON.stringify(logActivity.mock.calls)).not.toMatch(/Peanut/i)
  })
  it("400 for invalid input, 404 for an unknown entity", async () => {
    h.health = { view: true, edit: true, full: false }
    expect((await createHealth(req("POST", { ...allergy, severity: "deadly" }), kidParams({ entity: "allergies" }))).status).toBe(400)
    expect((await createHealth(req("POST", allergy), kidParams({ entity: "vaccines" }))).status).toBe(404)
  })
  it("deleting a medication administration record needs full", async () => {
    h.health = { view: true, edit: true, full: false }
    expect((await deleteHealth(req("DELETE"), kidParams({ entity: "medication-logs", itemId: "l1" }))).status).toBe(403)
  })
  it("the access log is for full (Owner/Admin) only", async () => {
    h.health = { view: true, edit: true, full: false }
    expect((await getAccessLog(req("GET"), kidParams())).status).toBe(403)
    h.health = { view: true, edit: true, full: true }
    const res = await getAccessLog(req("GET"), kidParams())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual([expect.objectContaining({ user_name: "Ana Muster", action: "view" })])
    // Reads the one access-log table, filtered to this child inside the caller's tenant.
    const read = h.db.queries.find((q) => q.table === "sensitive_data_access_log" && q.op === "select")
    expect(read?.eq).toEqual({ tenant_id: T1 })
    expect(read?.contains).toEqual({ kid_ids: [KID] })
  })
})

describe("Convert to allergy API", () => {
  const NOTE = "99999999-9999-4999-8999-999999999990"
  const convert = (body: unknown, entity = "notes") => convertNote(req("POST", body), kidParams({ entity, itemId: NOTE }))
  it("needs kid_health edit", async () => {
    h.health = { view: true, edit: false, full: false }
    expect((await convert(allergy)).status).toBe(403)
    expect(h.db.queries.some((q) => q.table === "kid_allergies")).toBe(false)
  })
  it("404 for another tenant's child and for anything but notes", async () => {
    h.health = { view: true, edit: true, full: false }
    expect((await convert(allergy, "allergies")).status).toBe(404)
    h.kidInTenant = false
    expect((await convert(allergy)).status).toBe(404)
  })
  it("400 when category or severity is missing (nothing is guessed)", async () => {
    h.health = { view: true, edit: true, full: false }
    expect((await convert({ allergen: "Peanuts" })).status).toBe(400)
  })
  it("201: the allergy is added, the note removed, and the activity entry names only the child", async () => {
    h.health = { view: true, edit: true, full: false }
    const res = await convert(allergy)
    expect(res.status).toBe(201)
    expect(h.db.queries.find((q) => q.table === "kid_medical_notes" && q.op === "delete")?.eq).toEqual({ tenant_id: T1, kid_id: KID, id: NOTE })
    expect(logActivity).toHaveBeenCalledWith(expect.anything(), "updated", "Health record", "Mia Keller", { id: KID })
    expect(JSON.stringify(logActivity.mock.calls)).not.toMatch(/Peanut/i)
  })
})

describe("Pickup & contacts API", () => {
  it("anyone who can see the child can read; only family editors can change", async () => {
    expect((await getCare(req("GET"), kidParams())).status).toBe(200)
    h.viewKid = false
    expect((await getCare(req("GET"), kidParams())).status).toBe(403)
    expect((await createCare(req("POST", { person_name: "X" }), kidParams({ entity: "restrictions" }))).status).toBe(403)
  })
  it("a restriction can only point at a guardian of this child's family", async () => {
    h.careEdit = true
    const bad = await createCare(req("POST", { person_name: "Someone", parent_id: NANNY }), kidParams({ entity: "restrictions" }))
    expect(bad.status).toBe(400)
    const ok = await createCare(req("POST", { person_name: "Tom Keller", parent_id: DAD }), kidParams({ entity: "restrictions" }))
    expect(ok.status).toBe(201)
    expect(logActivity).toHaveBeenCalledWith(expect.anything(), "added", "Pickup restriction", "Tom Keller", { id: KID })
  })
  it("diet needs family edit", async () => {
    expect((await putDiet(req("PUT", { preferences: ["vegetarian"] }), kidParams())).status).toBe(403)
    h.careEdit = true
    expect((await putDiet(req("PUT", { preferences: ["vegetarian"] }), kidParams())).status).toBe(200)
  })
})

describe("check-out", () => {
  const params = { params: Promise.resolve({ id: CLASS, date: "2026-12-19" }) }
  beforeEach(() => { h.can = { "attendance:edit": true, "attendance:view": true } })

  it("400 without who picked up", async () => {
    expect((await putAttendance(req("PUT", { kid_id: KID, action: "check_out" }), params)).status).toBe(400)
  })
  it("409 for a restricted guardian", async () => {
    h.restrictions = [{ id: "r1", person_name: "Tom Keller", parent_id: DAD, note: null }]
    const res = await putAttendance(req("PUT", { kid_id: KID, action: "check_out", picked_up_by: { type: "guardian", id: DAD } }), params)
    expect(res.status).toBe(409)
    expect(h.db.queries.some((q) => q.table === "kid_attendance" && q.op !== "select")).toBe(false)
  })
  it("409 for an authorised pickup whose validity has ended", async () => {
    h.pickups = [{ id: NANNY, name: "Nina", relation: "Nanny", phone: null, photo_path: null, id_check_note: null, valid_from: "2026-01-01", valid_until: "2026-12-01" }]
    expect((await putAttendance(req("PUT", { kid_id: KID, action: "check_out", picked_up_by: { type: "authorised_pickup", id: NANNY } }), params)).status).toBe(409)
  })
  it("stores who picked up (with a name snapshot) for a valid choice", async () => {
    const res = await putAttendance(req("PUT", { kid_id: KID, action: "check_out", picked_up_by: { type: "guardian", id: MOM } }), params)
    expect(res.status).toBe(200)
    const write = h.db.queries.find((q) => q.table === "kid_attendance" && q.op === "insert")
    expect(write?.payload).toEqual([expect.objectContaining({ picked_up_by_type: "guardian", picked_up_by_id: MOM, picked_up_by_name: "Lea Keller", status: "out" })])
    // check_out_to / back_up_check_out_to are read-only legacy columns: never written.
    expect((write?.payload as Record<string, unknown>[])[0]).not.toHaveProperty("check_out_to")
    expect((write?.payload as Record<string, unknown>[])[0]).not.toHaveProperty("back_up_check_out_to")
  })
  it("404 for a child that isn't in this class", async () => {
    const other = { params: Promise.resolve({ id: "another-class", date: "2026-12-19" }) }
    h.can = { "attendance:edit": true }
    expect((await putAttendance(req("PUT", { kid_id: KID, action: "check_in" }), other)).status).toBe(404)
  })
  it("pickup options leave out restricted guardians and show the restriction", async () => {
    h.restrictions = [{ id: "r1", person_name: "Tom Keller", parent_id: DAD, note: "Court order" }]
    const res = await getPickupOptions(req("GET", undefined, `http://x/api?kid_id=${KID}`), { params: Promise.resolve({ id: CLASS }) })
    const body = await res.json()
    expect(body.options.map((o: { name: string }) => o.name)).toEqual(["Lea Keller"])
    expect(body.restrictions).toHaveLength(1)
  })
})

describe("menu allergen names", () => {
  const params = { params: Promise.resolve({ id: CLASS }) }
  const url = "http://x/api?date=2026-12-21&meal_type=lunch"
  it("403 without kid_health view for the class (others only get the count)", async () => {
    h.can = { "curriculum:view": true }
    expect((await getMenuNames(req("GET", undefined, url), params)).status).toBe(403)
    expect(logged()).toEqual([])
  })
  it("names with kid_health view, each child logged", async () => {
    h.can = { "curriculum:view": true }
    h.classHealth = { view: true, edit: false, full: false }
    const res = await getMenuNames(req("GET", undefined, url), params)
    expect(await res.json()).toEqual([{ kid_id: KID, name: "Mia Keller", allergens: ["peanut"] }])
    expect(logged()).toEqual([expect.objectContaining({ subject_type: "class", subject_id: CLASS, kid_ids: [KID], action: "view", context: "menu" })])
  })
})

describe("exports", () => {
  it("health export is Owner-only", async () => {
    expect((await healthExport()).status).toBe(403)
    expect(logged()).toEqual([])
  })
  it("Owner gets a CSV and every child included is logged as 'export'", async () => {
    h.owner = true
    const res = await healthExport()
    expect(res.status).toBe(200)
    expect(res.headers.get("Content-Type")).toMatch(/text\/csv/)
    expect(await res.text()).toMatch(/Mia Keller.*allergy.*Peanuts/)
    expect(logged()).toEqual([expect.objectContaining({ subject_type: "tenant", subject_id: T1, kid_ids: [KID], action: "export", context: "health_export" })])
  })
  it("the children export never contains health data", async () => {
    h.levels = { families: "view" }
    const res = await childrenExport()
    const rows = await res.json()
    expect(Object.keys(rows[0]).sort()).toEqual(["class", "date_of_birth", "external_reference", "family", "firstname", "gender", "lastname"])
    const q = h.db.queries.find((x) => x.table === "kids")
    expect(q?.columns).not.toMatch(/allergy|special|kid_allergies|medic/)
  })
  it("own_only family access exports only their families' children", async () => {
    h.levels = { families: "own_only" }
    await childrenExport()
    expect(h.db.queries.find((x) => x.table === "kids")?.in).toEqual({ family_id: [FAMILY] })
    h.levels = {}
    expect((await childrenExport()).status).toBe(403)
  })
})

describe("attendance 'released to' filter", () => {
  it("matches picked_up_by_id on new rows and check_out_to on legacy rows", async () => {
    const { KidAttendanceRepository } = await import("@/app/api/modules/kid_attendance/kid_attendance.repository")
    await KidAttendanceRepository.findByClassFiltered(T1, CLASS, { releasedTo: MOM, page: 1, pageSize: 20 })
    const q = h.db.queries.find((x) => x.table === "kid_attendance")
    expect(q?.eq).toMatchObject({ tenant_id: T1, class_id: CLASS })
    expect(q?.or).toBe(`picked_up_by_id.eq.${MOM},check_out_to.eq.${MOM}`)
  })
  it("never puts a non-UUID into the or() filter", async () => {
    const { KidAttendanceRepository } = await import("@/app/api/modules/kid_attendance/kid_attendance.repository")
    const res = await KidAttendanceRepository.findByClassFiltered(T1, CLASS, { releasedTo: "x,tenant_id.neq.0", page: 1, pageSize: 20 })
    expect(res).toEqual({ rows: [], total: 0 })
    expect(h.db.queries.some((x) => x.or)).toBe(false)
  })
})
