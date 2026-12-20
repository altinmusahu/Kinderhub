import { beforeEach, describe, expect, it, vi } from "vitest"
import { PayrollRepository as repo } from "@/app/api/modules/payroll/payroll.repository"
import { UserRepository } from "@/app/api/modules/user/user.repository"
import { WorkTrackingRepository } from "@/app/api/modules/work_tracking/work_tracking.repository"
import { DEFAULT_ROLES } from "@/lib/permissions/default-roles"
import { fakeSupabase } from "../security/fake-supabase"
import { currency, month, rates, run_id, slip, staff, tenant, terms, user, work } from "./fixtures"

const state = vi.hoisted(() => ({ db: null as unknown as ReturnType<typeof import("../security/fake-supabase").fakeSupabase> }))
vi.mock("@/lib/supabase-admin", () => ({ get supabaseAdmin() { return state.db } }))
beforeEach(() => { state.db = fakeSupabase(() => ({ data: [], error: null })) })

describe("payroll storage boundaries", () => {
  it("does not load salaries or employment tax fields for default staff requests", async () => {
    await UserRepository.findAllWithWorkTrackingAndDepartment(tenant)
    await WorkTrackingRepository.findAll(tenant)
    for (const q of state.db.queries) {
      expect(q.eq.tenant_id).toBe(tenant)
      expect(q.columns).not.toMatch(/salary_tracking|withholding|children_allowances|\*/)
    }
    expect(DEFAULT_ROLES.filter(r => r.permissions.payroll !== "none").map(r => r.name)).toEqual(["Owner","Admin"])
  })
  it("uses tenant-bound data and the latest eligible work record and pay period", async () => {
    const employee = { id: user, name: "Anna", lastname: "Beispiel", is_active: false,
      work_tracking: [
        { ...terms, id: "old", start_date: "2025-01-01", end_date: "2026-02-28" },
        { ...terms, id: work, start_date: "2026-03-01", end_date: null },
      ], salary_tracking: [{ ...staff.salary!, date: "2025-01-01" }, { ...staff.salary!, id: "latest" }] }
    state.db = fakeSupabase(q => ({ data: q.table === "users" ? [employee] : q.table === "currency" ? [{ id: currency, currency: "EUR" }] : [], error: null }))
    const people = await repo.staff(tenant, month)
    expect(people).toMatchObject([{ active: false, currency: "EUR", salary: { id: "latest" }, work_id: work }])
    for (const q of state.db.queries) expect(q.eq.tenant_id).toBe(tenant)
  })
  it("uses a fresh unconfirmed template for each missing year", async () => {
    state.db = fakeSupabase(() => ({ data: null, error: null }))
    const earlier = await repo.rates(tenant, "2026")
    earlier.confirmed = true
    expect((await repo.rates(tenant, "2027")).confirmed).toBe(false)
    expect(state.db.queries[1].eq).toEqual({ tenant_id: tenant, key: "payroll.rates.2027" })
  })
  it("rolls back the draft header if settings change while drafting", async () => {
    state.db = fakeSupabase(() => ({ data: { id: run_id, rates_snapshot: { ...rates, ahv_bp: 300 } }, error: null }))
    await expect(repo.create(tenant, month, rates, [slip])).rejects.toThrow(/changed/)
    expect(state.db.queries).toHaveLength(2)
    expect(state.db.queries[1]).toMatchObject({ table: "payroll_runs", op: "delete", eq: { tenant_id: tenant, status: "draft", id: run_id } })
  })
  it("uses a conditional update to prevent concurrent approvals", async () => {
    state.db = fakeSupabase(() => ({ data: null, error: null }))
    await expect(repo.approve(tenant, run_id, user)).rejects.toThrow(/changed/)
    expect(state.db.queries[0]).toMatchObject({ eq: { tenant_id: tenant, id: run_id, status: "draft" }, payload: { approved_by: user, status: "approved" } })
  })
})
