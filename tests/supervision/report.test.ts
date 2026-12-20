import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { fakeSupabase } from "../security/fake-supabase"
import { DEFAULT_COMPLIANCE_RULES } from "@/lib/staff-compliance"
import { RatioRepository } from "@/app/api/modules/ratio/ratio.repository"
import { RatioService } from "@/app/api/modules/ratio/ratio.service"
import { StaffShiftsRepository } from "@/app/api/modules/staff_shifts/staff_shifts.repository"
import { StaffComplianceRepository } from "@/app/api/modules/staff_compliance/staff_compliance.repository"
import { TenantSettingsService } from "@/app/api/modules/tenant_settings/tenant_settings.service"
import { SensitiveAccessService } from "@/app/api/modules/sensitive_access/sensitive_access.service"
import { SupervisionRepository } from "@/app/api/modules/supervision/supervision.repository"
import { incidentCounts, weekdayRows } from "@/app/api/modules/supervision/supervision.service"
import { GET } from "@/app/api/supervision-report/route"
import { logActivity } from "@/lib/log-activity"

const tenant = "11111111-1111-4111-8111-111111111111"
const actor = "22222222-2222-4222-8222-222222222222"
const location = "33333333-3333-4333-8333-333333333333"
const staffA = "44444444-4444-4444-8444-444444444444"
const staffB = "55555555-5555-4555-8555-555555555555"

const state = vi.hoisted(() => ({ perms: new Set<string>(), db: null as unknown }))
vi.mock("@/lib/supabase-admin", () => ({ get supabaseAdmin() { return state.db } }))
vi.mock("@/lib/get-tenant", () => ({ getTenant: async () => ({ sub: actor, tenant_id: tenant }) }))
vi.mock("@/lib/log-activity", () => ({ logActivity: vi.fn() }))
vi.mock("@/lib/permissions/can", () => ({
  can: async (_s: unknown, key: string, action: string) => state.perms.has(`${key}:${action}`),
}))

const get = (q: string) => new NextRequest("http://local/api/supervision-report?" + q)
const query = `location_id=${location}&from=2026-11-01&to=2026-11-30`
const booking = (kid: string, days: Record<string, string>) => ({
  kid_id: kid, class_id: "c1", valid_from: "2026-08-01", valid_until: null, days: days as never, date_of_birth: null, kid_name: "Secret Child",
})

beforeEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  state.perms = new Set(["roster:view"])
  state.db = fakeSupabase(() => { throw new Error("Unexpected database access") })
  vi.spyOn(SensitiveAccessService, "record").mockResolvedValue()
  vi.spyOn(SupervisionRepository, "location").mockResolvedValue({ id: location, name: "Haus Sonne", licensed_places: 2 })
  vi.spyOn(SupervisionRepository, "classStaff").mockResolvedValue([staffA])
  vi.spyOn(SupervisionRepository, "users").mockResolvedValue([
    { id: staffA, name: "Anna Lead", role_id: null, is_active: true },
    { id: staffB, name: "Ben Shift", role_id: null, is_active: true },
  ])
  vi.spyOn(SupervisionRepository, "incidents").mockResolvedValue([
    { incident_type: "injury", severity: "minor" }, { incident_type: "injury", severity: "serious" }, { incident_type: "illness", severity: "minor" },
  ])
  vi.spyOn(RatioRepository, "classes").mockResolvedValue([{ id: "c1", name: "Sonne", location_id: location, schedule: null, capacity: 3 }])
  vi.spyOn(RatioRepository, "bookings").mockResolvedValue([
    booking("k1", { Monday: "full" }), booking("k2", { Monday: "half_am" }), booking("k3", { Monday: "half_am", Tuesday: "full" }),
  ])
  vi.spyOn(StaffShiftsRepository, "list").mockResolvedValue([{ user_id: staffB } as never])
  vi.spyOn(StaffShiftsRepository, "workRecords").mockResolvedValue([
    { user_id: staffA, start_date: "2020-01-01", end_date: null, position_name: "Gruppenleitung", qualification_level: "qualified", counts_toward_ratio: true, employment_percentage: 80 },
  ])
  vi.spyOn(RatioService, "rangeReport").mockResolvedValue({ from: "2026-11-01", to: "2026-11-30", rows: [], summary: [], rules: {} as never })
  vi.spyOn(TenantSettingsService, "get").mockResolvedValue({ ...DEFAULT_COMPLIANCE_RULES, required_for_all: ["criminal_record_extract", "first_aid"] } as never)
  vi.spyOn(StaffComplianceRepository, "items").mockResolvedValue([{
    id: "i1", tenant_id: tenant, user_id: staffA, type: "criminal_record_extract", title: "SECRET-TITLE", issued_on: "2026-06-01", expires_on: null,
    verified_by: actor, verified_at: "2026-06-02T08:00:00Z", result: "entries_reviewed", notes: "SECRET-NOTE", created_at: "x", updated_at: "x",
  }])
})

describe("supervision report building blocks", () => {
  it("compares licensed and booked places per weekday (peak of morning/afternoon), weekends only when booked", () => {
    const rows = weekdayRows(2, [booking("k1", { Monday: "full" }), booking("k2", { Monday: "half_am" }), booking("k3", { Monday: "half_am" })], "2026-11-01", "2026-11-30")
    expect(rows.map((r) => r.weekday)).toEqual(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"])
    expect(rows[0]).toMatchObject({ booked: 3, am: 3, pm: 1, licensed: 2, free: -1 })
    expect(weekdayRows(null, [booking("k1", { Saturday: "full" })], "2026-11-01", "2026-11-30").find((r) => r.weekday === "Saturday"))
      .toMatchObject({ booked: 1, free: null })
  })
  it("counts incidents by type and severity", () => {
    const c = incidentCounts([{ incident_type: "injury", severity: "minor" }, { incident_type: "injury", severity: "serious" }])
    expect(c).toEqual({ total: 2, by_type: [{ type: "injury", count: 2 }], by_severity: { minor: 1, moderate: 0, serious: 1 } })
  })
})

describe("GET /api/supervision-report", () => {
  it("needs roster view", async () => {
    state.perms = new Set()
    expect((await GET(get(query))).status).toBe(403)
    expect(SupervisionRepository.location).not.toHaveBeenCalled()
  })
  it("rejects a bad period", async () => {
    expect((await GET(get(`location_id=${location}&from=2026-12-01&to=2026-11-01`))).status).toBe(400)
    expect((await GET(get(`location_id=${location}&from=2025-01-01&to=2026-11-01`))).status).toBe(400)
  })
  it("leaves out check statuses and incidents without those permissions, and logs nothing sensitive", async () => {
    const res = await GET(get(query))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.compliance_included).toBe(false)
    expect(body.staff.map((s: { name: string }) => s.name)).toEqual(["Anna Lead", "Ben Shift"])
    expect(body.staff.every((s: { compliance: unknown }) => s.compliance === null)).toBe(true)
    expect(body.incidents).toBeNull()
    expect(SupervisionRepository.incidents).not.toHaveBeenCalled()
    expect(StaffComplianceRepository.items).not.toHaveBeenCalled()
    expect(SensitiveAccessService.record).not.toHaveBeenCalled()
    expect(body.capacity).toEqual({ licensed_places: 2, classes_capacity: 3, over: 1 })
    expect(body.weekdays[0]).toMatchObject({ weekday: "Monday", booked: 3, free: -1 })
    expect(JSON.stringify(body)).not.toContain("Secret Child")
    expect(logActivity).toHaveBeenCalledWith(expect.anything(), "exported", "Supervision report", "Haus Sonne", { id: location }, expect.anything())
  })
  it("with staff checks: statuses only (no result, notes or title), logged as a staff_checks export", async () => {
    state.perms = new Set(["roster:view", "staff_checks:view", "incidents:view"])
    const body = await (await GET(get(query))).json()
    const anna = body.staff.find((s: { user_id: string }) => s.user_id === staffA)
    expect(anna).toMatchObject({ position: "Gruppenleitung", qualification: "qualified", pensum: 80 })
    expect(anna.compliance.status).toBe("missing")
    expect(anna.compliance.checks).toEqual(expect.arrayContaining([
      { type: "criminal_record_extract", status: expect.any(String) }, { type: "first_aid", status: "missing" },
    ]))
    const text = JSON.stringify(body)
    for (const secret of ["SECRET-NOTE", "SECRET-TITLE", "entries_reviewed", "2026-06-01"]) expect(text).not.toContain(secret)
    expect(SensitiveAccessService.record).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: tenant, userId: actor, resource: "staff_checks", action: "export", context: "supervision_report", userIds: [staffA, staffB],
    }))
    expect(body.incidents).toEqual({ total: 3, by_type: [{ type: "injury", count: 2 }, { type: "illness", count: 1 }], by_severity: { minor: 2, moderate: 0, serious: 1 } })
  })
})
