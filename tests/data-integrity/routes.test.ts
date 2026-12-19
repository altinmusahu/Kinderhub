import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"

const T1 = "11111111-1111-4111-8111-111111111111"
const ME = "22222222-2222-4222-8222-222222222222"
const OTHER = "33333333-3333-4333-8333-333333333333"

const h = vi.hoisted(() => ({
  session: null as null | { sub: string; tenant_id: string; email: string; role: string; exp: number },
  canResult: true,
  staffLevel: "full" as string,
  parentUpdate: vi.fn(),
  enroll: vi.fn(),
  users: [] as Record<string, unknown>[],
}))

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }))
const logActivity = vi.hoisted(() => vi.fn())
vi.mock("@/lib/log-activity", () => ({ logActivity }))
vi.mock("@/lib/get-tenant", () => ({
  getTenant: async () => { if (!h.session) throw new Error("Unauthorized"); return h.session },
}))
vi.mock("@/lib/permissions/can", () => ({
  can: async () => h.canResult,
  getMyPermissionLevel: async () => h.staffLevel,
}))
vi.mock("@/app/api/modules/parents/parents.repository", () => ({
  ParentsRepository: {
    findById: async () => ({ id: "p1", family_id: "f1", firstname: "Lea", lastname: "Meier" }),
    update: h.parentUpdate,
    delete: vi.fn(),
  },
}))
vi.mock("@/app/api/modules/class_enrollment/class_enrollment.service", async (orig) => {
  const real = await orig<typeof import("@/app/api/modules/class_enrollment/class_enrollment.service")>()
  return { ...real, ClassEnrollmentService: { enroll: h.enroll } }
})
vi.mock("@/app/api/modules/user/user.service", async (orig) => {
  const real = await orig<typeof import("@/app/api/modules/user/user.service")>()
  return { ...real, UserService: { getAll: async () => h.users } }
})

import { PATCH as patchParent } from "@/app/api/parents/[id]/route"
import { PUT as enrollKid } from "@/app/api/kids/[class_id]/kids/[kid_id]/route"
import { GET as listUsers } from "@/app/api/users/route"
import { EnrollmentBlockedError } from "@/app/api/modules/class_enrollment/class_enrollment.service"

const json = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "Content-Type": "application/json" } })

beforeEach(() => {
  vi.clearAllMocks()
  h.session = { sub: ME, tenant_id: T1, email: "me@x.ch", role: "Admin", exp: 0 }
  h.canResult = true
  h.staffLevel = "full"
  h.parentUpdate.mockImplementation(async (_id: string, _t: string, payload: Record<string, unknown>) => ({ id: "p1", ...payload }))
})

describe("PATCH /api/parents/:id", () => {
  const params = { params: Promise.resolve({ id: "p1" }) }

  it("a narrow update only writes that field", async () => {
    const res = await patchParent(json("http://x/api/parents/p1", "PATCH", { pick_up: true }), params)
    expect(res.status).toBe(200)
    const payload = h.parentUpdate.mock.calls[0][2] as Record<string, unknown>
    const written = Object.fromEntries(Object.entries(payload).filter(([, v]) => v !== undefined))
    expect(written).toEqual({ pick_up: true })
    expect(logActivity).toHaveBeenCalledWith(expect.anything(), "updated", "Parent", "Lea Meier", { id: "p1" })
  })

  it("never writes the old custody-file flag (it is derived from custody documents now)", async () => {
    const res = await patchParent(json("http://x/api/parents/p1", "PATCH", { has_legal_custody_file_uploaded: true }), params)
    expect(res.status).toBe(200)
    const payload = h.parentUpdate.mock.calls[0][2] as Record<string, unknown>
    expect(Object.entries(payload).filter(([, v]) => v !== undefined)).toEqual([])
    expect(payload).not.toHaveProperty("has_legal_custody_file_uploaded")
  })

  it("rejects an AHV number as external reference", async () => {
    const res = await patchParent(json("http://x/api/parents/p1", "PATCH", { personal_number: "756.1234.5678.97" }), params)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/AHV/)
    expect(h.parentUpdate).not.toHaveBeenCalled()
  })
})

describe("PUT /api/kids/:classId/kids/:kidId", () => {
  const params = { params: Promise.resolve({ class_id: "c1", kid_id: "k1" }) }

  it("returns 409 with the block code so the UI can offer the waitlist / override", async () => {
    h.enroll.mockRejectedValue(new EnrollmentBlockedError("CLASS_FULL", "Willow is full", {
      class_id: "c1", kid_id: "k1", capacity: 2, enrolled: 2, kid_age_months: 40,
      min_age_months: 36, max_age_months: 71, reference_date: "2026-12-19", age_fit: "in_range",
    }))
    const res = await enrollKid(json("http://x", "PUT"), params)
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: "CLASS_FULL", details: { capacity: 2 } })
    expect(logActivity).not.toHaveBeenCalled()
  })

  it("requires a reason to override and 403s without classes:edit", async () => {
    expect((await enrollKid(json("http://x", "PUT", { override_age_range: true }), params)).status).toBe(400)
    h.canResult = false
    expect((await enrollKid(json("http://x", "PUT", {}), params)).status).toBe(403)
    expect(h.enroll).not.toHaveBeenCalled()
  })

  it("logs the override without copying the reason into the activity feed", async () => {
    h.enroll.mockResolvedValue({
      cls: { id: "c1", name: "Willow", capacity: 12, min_age_months: 36, max_age_months: 71, starts_at: null },
      kid: { id: "k1", firstname: "Mia", lastname: "Keller" },
      decision: { ok: true, already_enrolled: false, override: { reason: "speech therapy schedule" } },
    })
    const res = await enrollKid(json("http://x", "PUT", { override_age_range: true, override_reason: "speech therapy schedule" }), params)
    expect(res.status).toBe(200)
    expect(h.enroll).toHaveBeenCalledWith(expect.objectContaining({ tenantId: T1, userId: ME, canOverrideAge: true }))
    const [, , entity, text, ref] = logActivity.mock.calls[0]
    expect(entity).toBe("Child")
    expect(text).toContain("age range 3–5 yr overridden")
    expect(text).not.toContain("speech")
    expect(ref).toEqual({ id: "k1" })
  })
})

describe("GET /api/users — AHV/AVS numbers", () => {
  beforeEach(() => {
    h.users = [
      { id: ME, name: "Me", personal_number: "756.1111.2222.33" },
      { id: OTHER, name: "Other", personal_number: "7569999888877" },
    ]
  })

  it("are full for payroll authority (staff: full)", async () => {
    const body = await (await listUsers()).json()
    expect(body.map((u: { personal_number: string }) => u.personal_number)).toEqual(["756.1111.2222.33", "7569999888877"])
  })

  it("are masked for everyone else, except their own", async () => {
    h.staffLevel = "view"
    const body = await (await listUsers()).json()
    expect(body.map((u: { personal_number: string }) => u.personal_number)).toEqual(["756.1111.2222.33", "756.••••.••••.77"])
  })
})
