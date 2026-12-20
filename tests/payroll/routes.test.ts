import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { fakeSupabase } from "../security/fake-supabase"
import { actor, basis, currency, entry, month, payment, rates, ref, run, run_id, slip, slip_id, staff, tenant, terms, user, work } from "./fixtures"
import { PayrollRepository as repo } from "@/app/api/modules/payroll/payroll.repository"
import { BillingRepository } from "@/app/api/modules/billing/billing.repository"
import { SensitiveAccessService } from "@/app/api/modules/sensitive_access/sensitive_access.service"
import { GET as workspace, POST as draft, DELETE as discard } from "@/app/api/payroll/route"
import { GET as personal } from "@/app/api/payroll/mine/route"
import { GET as pdf } from "@/app/api/payroll/payslips/[id]/route"
import { GET as annual } from "@/app/api/payroll/annual/route"
import { POST as paymentFile } from "@/app/api/payroll/payment/route"
import { POST as approve } from "@/app/api/payroll/approve/route"
import { PUT as saveTerms } from "@/app/api/payroll/terms/route"
import { PUT as saveRates } from "@/app/api/payroll/rates/route"
import { logActivity } from "@/lib/log-activity"

const state = vi.hoisted(() => ({ level: "none", db: null as unknown as ReturnType<typeof import("../security/fake-supabase").fakeSupabase> }))
vi.mock("@/lib/supabase-admin", () => ({ get supabaseAdmin() { return state.db } }))
vi.mock("@/lib/get-tenant", () => ({ getTenant: async () => ({ sub: actor, tenant_id: tenant }) }))
vi.mock("@/lib/log-activity", () => ({ logActivity: vi.fn() }))
vi.mock("@/lib/permissions/can", () => ({
  getMyPermissionLevel: async () => state.level,
  can: async (_s: unknown, key: string, action: string) => key === "payroll" &&
    ["none","view","edit","full"].indexOf(state.level) >= ["none","view","edit","full"].indexOf(action),
}))

const get = (params: string) => new NextRequest("http://local/api/payroll?" + params)
const post = (body: unknown) => new NextRequest("http://local/api/payroll", { method: "POST", body: JSON.stringify(body) })
const params = { params: Promise.resolve({ id: slip_id }) }
const draftRun = { ...run, status: "draft" as const, approved_at: null }

beforeEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  state.level = "none"
  state.db = fakeSupabase(() => { throw new Error("Unexpected database access") })
  vi.spyOn(SensitiveAccessService, "record").mockResolvedValue()
})

describe("payroll authorization and audit", () => {
  it("denies management to an ordinary employee and releases only their approved rows", async () => {
    expect((await workspace(get("month=" + month))).status).toBe(403)
    state.db = fakeSupabase(() => ({ data: [], error: null }))
    expect((await personal(get("year=2026"))).status).toBe(200)
    expect(state.db.queries[0].eq).toMatchObject({ user_id: actor, tenant_id: tenant, "payroll_runs.tenant_id": tenant, "payroll_runs.status": "approved" })
    expect(SensitiveAccessService.record).toHaveBeenCalledWith(expect.objectContaining({ userIds: [actor], action: "view", resource: "payroll" }))
  })
  it("scopes PDF lookups to the session, even for a known slip id", async () => {
    state.db = fakeSupabase(() => ({ data: null, error: null }))
    expect((await pdf(get("lang=de"), params)).status).toBe(404)
    expect(state.db.queries[0].eq).toMatchObject({ id: slip_id, user_id: actor, tenant_id: tenant, "payroll_runs.status": "approved" })
    expect(SensitiveAccessService.record).not.toHaveBeenCalled()
  })
  it("serves the employee's PDF privately, without a reusable storage URL", async () => {
    vi.spyOn(repo, "approvedSlip").mockResolvedValue({ ...slip, user_id: actor })
    const res = await pdf(get("lang=fr"), params)
    expect(res.headers.get("cache-control")).toContain("no-store")
    expect(res.headers.get("content-type")).toBe("application/pdf")
    expect(SensitiveAccessService.record).toHaveBeenCalledWith(expect.objectContaining({ userIds: [actor], action: "export" }))
  })
  it("denies PDF, edit and export when logging fails, without exposing internal errors", async () => {
    state.level = "full"
    vi.mocked(SensitiveAccessService.record).mockRejectedValue(new Error("private error"))
    vi.spyOn(repo, "approvedSlip").mockResolvedValue(slip)
    vi.spyOn(repo, "hasWork").mockResolvedValue(true)
    const write = vi.spyOn(repo, "saveTerms")
    vi.spyOn(repo, "run").mockResolvedValue(run)
    for (const res of [await pdf(get("lang=it"), params), await saveTerms(post({ user_id: user, work_id: work, terms })), await paymentFile(post(payment))]) {
      expect(res.status).toBe(500)
      expect(await res.text()).not.toContain("private error")
    }
    expect(write).not.toHaveBeenCalled()
    expect(logActivity).not.toHaveBeenCalled()
  })
  it("viewers cannot draft and editors cannot approve, confirm rates or export batches", async () => {
    state.level = "view"
    expect((await draft(post({ month, entries: [entry] }))).status).toBe(403)
    state.level = "edit"
    for (const r of [await approve(post(ref)), await saveRates(post({ year: "2026", rates })), await annual(get("year=2026")), await paymentFile(post(payment))])
      expect(r.status).toBe(403)
  })
  it("uses the session tenant and a validated annual key for confirmed settings", async () => {
    state.level = "full"
    state.db = fakeSupabase(() => ({ data: { id: work, key: "payroll.rates.2026" }, error: null }))
    expect((await saveRates(post({ year: "2026", rates }))).status).toBe(200)
    expect(state.db.queries[0].payload).toMatchObject({ tenant_id: tenant, key: "payroll.rates.2026", updated_by: actor, value: rates })
    expect((await saveRates(post({ year: "2026.unknown", rates }))).status).toBe(400)
  })
  it("validates the employment record before auditing or editing it", async () => {
    state.level = "edit"
    vi.spyOn(repo, "hasWork").mockResolvedValue(false)
    expect((await saveTerms(post({ user_id: user, work_id: work, terms }))).status).toBe(404)
    expect(repo.hasWork).toHaveBeenCalledWith(tenant, user, work)
    expect(SensitiveAccessService.record).not.toHaveBeenCalled()
  })
})

describe("draft through approval", () => {
  beforeEach(() => {
    state.level = "full"
    vi.spyOn(repo, "rates").mockResolvedValue(rates)
    vi.spyOn(repo, "employer").mockResolvedValue("Kita")
    vi.spyOn(repo, "staff").mockResolvedValue([staff])
    vi.spyOn(BillingRepository, "currencies").mockResolvedValue([{ id: currency, currency: "CHF" }])
  })
  it("calculates from salary history, never client totals, and audits the affected staff", async () => {
    vi.spyOn(repo, "basis").mockResolvedValue(basis)
    const create = vi.spyOn(repo, "create").mockResolvedValue(run_id)
    const res = await draft(post({ month, entries: [entry] }))
    expect(res.status).toBe(201)
    expect(repo.basis).toHaveBeenCalledWith(tenant, user, month, null)
    expect(create).toHaveBeenCalledWith(tenant, month, rates, [expect.objectContaining({ gross_minor: 300000, net_minor: 285000 })])
    expect(SensitiveAccessService.record).toHaveBeenCalledWith(expect.objectContaining({ tenantId: tenant, userIds: [user], action: "edit" }))
    expect(logActivity).toHaveBeenCalledWith(expect.anything(), "added", "Payroll run", undefined, { id: run_id })
  })
  it("does not save foreign employees or non-CHF pay", async () => {
    vi.spyOn(repo, "basis").mockResolvedValue(basis)
    const create = vi.spyOn(repo, "create")
    expect((await draft(post({ month, entries: [{ ...entry, user_id: actor }] }))).status).toBe(404)
    vi.mocked(BillingRepository.currencies).mockResolvedValue([{ id: currency, currency: "EUR" }])
    expect((await draft(post({ month, entries: [entry] }))).status).toBe(400)
    expect(create).not.toHaveBeenCalled()
  })
  it("blocks changed rates and PDF failures before locking the run, and supports retry", async () => {
    vi.spyOn(repo, "run").mockResolvedValue(draftRun)
    vi.mocked(repo.rates).mockResolvedValueOnce({ ...rates, ahv_bp: 600 })
    const store = vi.spyOn(repo, "storePdf").mockRejectedValueOnce(new Error("upload failed")).mockResolvedValue()
    // The archived copy is rendered in each employee's language.
    vi.spyOn(repo, "slipLanguages").mockResolvedValue(new Map([[user, "fr" as const]]))
    const lock = vi.spyOn(repo, "approve").mockResolvedValue()
    expect((await approve(post(ref))).status).toBe(409)
    expect(store).not.toHaveBeenCalled()
    expect((await approve(post(ref))).status).toBe(500)
    expect(lock).not.toHaveBeenCalled()
    expect((await approve(post(ref))).status).toBe(200)
    expect(store).toHaveBeenLastCalledWith(tenant, expect.objectContaining({ user_id: user }), expect.any(Buffer), "fr")
    expect(lock).toHaveBeenCalledWith(tenant, run_id, actor)
  })
  it("does not discard or reapprove an approved month", async () => {
    vi.spyOn(repo, "run").mockResolvedValue(run)
    expect((await discard(post(ref))).status).toBe(409)
    expect((await approve(post(ref))).status).toBe(409)
    expect(logActivity).not.toHaveBeenCalled()
  })
  it("exports approved payments and keeps bank details out of audit and activities", async () => {
    vi.spyOn(repo, "run").mockResolvedValueOnce(draftRun).mockResolvedValue(run)
    expect((await paymentFile(post(payment))).status).toBe(409)
    const res = await paymentFile(post(payment))
    expect(res.status).toBe(200)
    expect(await res.text()).toContain(payment.debtor)
    expect(JSON.stringify(vi.mocked(logActivity).mock.calls)).not.toContain(payment.debtor)
    expect(SensitiveAccessService.record).toHaveBeenCalledWith(expect.objectContaining({ action: "export", context: "payroll_payment", userIds: [user] }))
  })
})
