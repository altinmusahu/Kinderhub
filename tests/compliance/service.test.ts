import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }))

import { StaffComplianceRepository } from "@/app/api/modules/staff_compliance/staff_compliance.repository"
import {
  StaffComplianceService, StaffCheckInvalidError, CRIMINAL_RECORD_UPLOAD_MESSAGE,
} from "@/app/api/modules/staff_compliance/staff_compliance.service"
import type { StaffComplianceItem } from "@/app/api/modules/staff_compliance/staff_compliance.types"
import { SensitiveAccessRepository } from "@/app/api/modules/sensitive_access/sensitive_access.repository"
import { TenantSettingsRepository } from "@/app/api/modules/tenant_settings/tenant_settings.repository"
import { NotificationsRepository } from "@/app/api/modules/notifications/notifications.repository"
import { setEmailSender } from "@/lib/email"

const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const ME = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const STAFF = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
const ADMIN_ROLE = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
const viewer = { tenantId: T, userId: ME }
const NOW = new Date("2027-03-01T09:00:00Z") // Monday

let rows: StaffComplianceItem[]
let logs: Record<string, unknown>[]

const row = (p: Partial<StaffComplianceItem>): StaffComplianceItem => ({
  id: "item1", tenant_id: T, user_id: STAFF, type: "first_aid", title: "First aid", issued_on: "2026-01-10", expires_on: "2028-01-10",
  verified_by: ME, verified_at: "2026-01-11T08:00:00Z", result: null, notes: null, created_at: "x", updated_at: "x", ...p,
})

beforeEach(() => {
  vi.restoreAllMocks()
  rows = []
  logs = []
  vi.spyOn(SensitiveAccessRepository, "insert").mockImplementation(async (r) => { logs.push(r as never) })
  vi.spyOn(TenantSettingsRepository, "findOne").mockImplementation(async (_t, key) =>
    key === "notifications" ? ({ value: { email_enabled: true } } as never) : null)
  vi.spyOn(StaffComplianceRepository, "staffMember").mockResolvedValue({ id: STAFF, name: "Lea Meier", is_active: true, role_id: null, role_name: "Staff" })
  vi.spyOn(StaffComplianceRepository, "activeStaff").mockResolvedValue([{ id: STAFF, name: "Lea Meier", is_active: true, role_id: null, role_name: "Staff" }])
  vi.spyOn(StaffComplianceRepository, "userNames").mockResolvedValue(new Map([[ME, "Nina Admin"]]))
  vi.spyOn(StaffComplianceRepository, "items").mockImplementation(async () => rows)
  vi.spyOn(StaffComplianceRepository, "item").mockImplementation(async (_t, id) => rows.find((r) => r.id === id) ?? null)
  vi.spyOn(StaffComplianceRepository, "insert").mockImplementation(async (r) => {
    const saved = { ...r, id: `item${rows.length + 1}`, created_at: "x", updated_at: "x" } as StaffComplianceItem
    rows.push(saved)
    return saved
  })
  vi.spyOn(StaffComplianceRepository, "update").mockImplementation(async (_t, id, patch) => {
    const i = rows.findIndex((r) => r.id === id)
    rows[i] = { ...rows[i], ...patch }
    return rows[i]
  })
  vi.spyOn(StaffComplianceRepository.files, "list").mockResolvedValue([])
  vi.spyOn(StaffComplianceRepository.files, "signedUrls").mockResolvedValue([])
  vi.spyOn(StaffComplianceRepository.files, "upload").mockResolvedValue()
})

describe("criminal-record checks", () => {
  it("are recorded as checked by the current user, with the rule's next due date, no notes and the type as title", async () => {
    const { item } = await StaffComplianceService.create(viewer, STAFF, { type: "special_criminal_record_extract", issued_on: "2027-02-15", result: "no_entries" }, NOW)
    expect(item).toMatchObject({
      type: "special_criminal_record_extract", title: "Special criminal record extract", issued_on: "2027-02-15",
      expires_on: "2030-02-15", verified_by: ME, verified_at: NOW.toISOString(), result: "no_entries", notes: null, files: [], can_attach: false,
    })
  })

  it("refuse uploads: nothing stored, nothing logged", async () => {
    rows = [row({ id: "crim", type: "criminal_record_extract", title: "Criminal record extract", result: "no_entries" })]
    const file = new File(["%PDF"], "extract.pdf", { type: "application/pdf" })
    await expect(StaffComplianceService.addFile(viewer, "crim", file)).rejects.toThrow(CRIMINAL_RECORD_UPLOAD_MESSAGE)
    await expect(StaffComplianceService.addFile(viewer, "crim", file)).rejects.toBeInstanceOf(StaffCheckInvalidError)
    expect(StaffComplianceRepository.files.upload).not.toHaveBeenCalled()
    expect(logs).toEqual([])
  })
})

describe("D6 logging", () => {
  it("a view is logged (staff_checks, user_ids) before the data is returned", async () => {
    rows = [row({})]
    await StaffComplianceService.forStaff(viewer, STAFF, NOW)
    expect(logs).toEqual([{
      tenant_id: T, user_id: ME, resource: "staff_checks", action: "view", context: "staff_profile",
      subject_type: "user", subject_id: STAFF, kid_ids: [], user_ids: [STAFF],
    }])
  })

  it("fails closed: no log row → no data", async () => {
    rows = [row({})]
    vi.mocked(SensitiveAccessRepository.insert).mockRejectedValue(new Error("db down"))
    await expect(StaffComplianceService.forStaff(viewer, STAFF, NOW)).rejects.toThrow("db down")
    await expect(StaffComplianceService.overview(viewer, NOW)).rejects.toThrow("db down")
  })

  it("the new-hire export is logged as an export", async () => {
    vi.spyOn(StaffComplianceRepository, "employment").mockResolvedValue(new Map([[STAFF, { first_start: "2027-02-01", position_name: "Educator" }]]))
    const r = await StaffComplianceService.newHires(viewer, { exporting: true }, NOW)
    expect(r.rows.map((x) => [x.name, x.start_date, x.status])).toEqual([["Lea Meier", "2027-02-01", "missing"]])
    expect(logs[0]).toMatchObject({ action: "export", context: "new_hire_export", subject_type: "tenant", user_ids: [STAFF] })
  })
})

describe("editing", () => {
  it("changing the dates of a verified certificate clears the verification; verified: true sets it again", async () => {
    rows = [row({ expires_on: "2027-12-31" })] // entered by hand (not the rule's default)
    const { item } = await StaffComplianceService.update(viewer, "item1", { issued_on: "2026-02-01" }, NOW)
    expect(item).toMatchObject({ issued_on: "2026-02-01", expires_on: "2027-12-31", verified_by: null, verified_at: null, status: "unverified" })
    const again = await StaffComplianceService.update(viewer, "item1", { verified: true }, NOW)
    expect(again.item).toMatchObject({ verified_by: ME, status: "ok" })
  })

  it("an expiry at the rule's default follows a new issue date", async () => {
    rows = [row({ issued_on: "2026-01-10", expires_on: "2028-01-10" })]
    const { item } = await StaffComplianceService.update(viewer, "item1", { issued_on: "2026-06-30" }, NOW)
    expect(item.expires_on).toBe("2028-06-30")
  })

  it("refuses an issue date in the future", async () => {
    await expect(StaffComplianceService.create(viewer, STAFF, { type: "first_aid", issued_on: "2027-03-02" }, NOW)).rejects.toBeInstanceOf(StaffCheckInvalidError)
  })
})

describe("daily job", () => {
  it("notifies and emails once per milestone, digest once a day — running twice changes nothing", async () => {
    const keys = new Set<string>()
    const inserted: { title: string; user_id: string | null; role_id: string | null }[] = []
    vi.spyOn(StaffComplianceRepository, "tenantIds").mockResolvedValue([T])
    vi.spyOn(StaffComplianceRepository, "digestRoles").mockResolvedValue([ADMIN_ROLE])
    vi.spyOn(NotificationsRepository, "userInTenant").mockResolvedValue(true)
    vi.spyOn(NotificationsRepository, "roleInTenant").mockResolvedValue(true)
    vi.spyOn(NotificationsRepository, "recipientEmails").mockImplementation(async (_t, userId) => (userId ? ["lea@example.ch"] : ["admin@example.ch"]))
    vi.spyOn(NotificationsRepository, "insertOnce").mockImplementation(async (r, key) => {
      if (keys.has(`${r.tenant_id}:${key}`)) return null
      keys.add(`${r.tenant_id}:${key}`)
      inserted.push({ title: r.title, user_id: r.user_id, role_id: r.role_id })
      return { ...r, id: key, read_at: null, created_at: "x" }
    })
    const sent: { to: string; subject: string; text: string }[] = []
    setEmailSender({ async send(m) { sent.push(m); return { sent: true, id: String(sent.length) } } })

    // First aid expiring in 30 days; criminal-record extract missing (required for everyone by default).
    rows = [row({ id: "fa", type: "first_aid", issued_on: "2025-03-31", expires_on: "2027-03-31" })]
    try {
      expect(await StaffComplianceService.runDaily(NOW)).toEqual({ tenants: 1, staff_notified: 4, digests: 1 })
      expect(await StaffComplianceService.runDaily(NOW)).toEqual({ tenants: 1, staff_notified: 0, digests: 0 })
    } finally {
      setEmailSender()
    }

    expect(inserted.map((i) => i.title)).toEqual([
      "Please hand in your paediatric first aid",
      "Please hand in your criminal record extract",
      "Please hand in your special criminal record extract",
      "Your first aid expires on 31/03/2027",
      "Staff checks: 4 need attention",
    ])
    expect(sent).toHaveLength(5)
    // The digest carries counts only — no names, no types, no results.
    const digest = sent.find((m) => m.to === "admin@example.ch")!
    expect(digest.text).toMatch(/^Expired: 0 · Missing: 3 · Expiring within 60 days: 1 · Not verified: 0\./)
    expect(digest.text).not.toMatch(/Lea|criminal|first aid/i)
  })
})
