import { describe, it, expect, vi, beforeEach } from "vitest"
import { RESOURCES, type PermissionLevel, type ResourceKey } from "@/lib/permissions/resources"

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }))

const repo = vi.hoisted(() => ({
  findPlanCode: vi.fn(),
  countUserMessagesSince: vi.fn(),
  countUserMessagesByUserSince: vi.fn(),
  staffExists: vi.fn(),
  createConversation: vi.fn(),
  findConversation: vi.fn(),
}))
vi.mock("@/app/api/modules/ai_assistant/ai_assistant.repository", () => ({ AiAssistantRepository: repo }))

const users = vi.hoisted(() => ({ getUsersWithWorkTrackingAndDepartment: vi.fn() }))
vi.mock("@/app/api/modules/user/user.service", () => ({ UserService: users }))

import {
  AiAssistantService, AssistantNotFoundError, AssistantQuotaError, AssistantRateLimitError,
  getMonthlyLimit, nameMatches, startOfMonthUtc,
} from "@/app/api/modules/ai_assistant/ai_assistant.service"

const TENANT = "11111111-1111-4111-8111-111111111111"
const ME = "22222222-2222-4222-8222-222222222222"
const ARBEN = "33333333-3333-4333-8333-333333333333"

const levels = (overrides: Partial<Record<ResourceKey, PermissionLevel>> = {}) =>
  ({ ...Object.fromEntries(RESOURCES.map((r) => [r.key, "none"])), ...overrides }) as Record<ResourceKey, PermissionLevel>

beforeEach(() => vi.clearAllMocks())

describe("quota", () => {
  it("maps plan codes to limits (Starter 500, Growth 3000, Enterprise unlimited, default Starter)", () => {
    expect(getMonthlyLimit("starter")).toBe(500)
    expect(getMonthlyLimit("Growth")).toBe(3000)
    expect(getMonthlyLimit("enterprise")).toBeNull()
    expect(getMonthlyLimit(null)).toBe(500)
    expect(getMonthlyLimit("legacy-plan")).toBe(500)
  })

  it("counts from the first of the month (UTC)", () => {
    expect(startOfMonthUtc(new Date("2026-12-10T15:00:00Z")).toISOString()).toBe("2026-12-01T00:00:00.000Z")
  })

  it("allows below the limit and rejects at the limit", async () => {
    repo.findPlanCode.mockResolvedValue("starter")
    repo.countUserMessagesSince.mockResolvedValue(499)
    await expect(AiAssistantService.assertWithinQuota(TENANT)).resolves.toBeUndefined()
    repo.countUserMessagesSince.mockResolvedValue(500)
    await expect(AiAssistantService.assertWithinQuota(TENANT)).rejects.toBeInstanceOf(AssistantQuotaError)
    expect(repo.countUserMessagesSince).toHaveBeenCalledWith(TENANT, expect.any(Date))
  })

  it("never counts for unlimited plans", async () => {
    repo.findPlanCode.mockResolvedValue("enterprise")
    await AiAssistantService.assertWithinQuota(TENANT)
    expect(repo.countUserMessagesSince).not.toHaveBeenCalled()
  })

  it("rate-limits at 10 messages per user per minute", async () => {
    repo.countUserMessagesByUserSince.mockResolvedValue(9)
    await expect(AiAssistantService.assertWithinRateLimit(TENANT, ME)).resolves.toBeUndefined()
    repo.countUserMessagesByUserSince.mockResolvedValue(10)
    await expect(AiAssistantService.assertWithinRateLimit(TENANT, ME)).rejects.toBeInstanceOf(AssistantRateLimitError)
  })
})

describe("conversations", () => {
  it("rejects a conversation id that isn't this tenant's/user's", async () => {
    repo.findConversation.mockResolvedValue(null)
    await expect(AiAssistantService.getOrCreateConversation(TENANT, ME, ARBEN)).rejects.toBeInstanceOf(AssistantNotFoundError)
    expect(repo.findConversation).toHaveBeenCalledWith(ARBEN, TENANT, ME)
  })
})

describe("find_staff_member", () => {
  const roster = [
    { id: ARBEN, name: "Arbën", lastname: "Krasniqi", position_name: "Lead teacher", salary: 900, email: "a@x.al", phone_number: "044111222" },
    { id: ME, name: "Drita", lastname: "Berisha", position_name: null, salary: 700, email: "d@x.al", phone_number: "044333444" },
  ]

  it("matches names ignoring case/diacritics, returns only id/display_name/position", async () => {
    users.getUsersWithWorkTrackingAndDepartment.mockResolvedValue(roster)
    const r = await AiAssistantService.findStaffMembers(TENANT, ME, "full", "arben")
    expect(r).toEqual({ permitted: true, matches: [{ id: ARBEN, display_name: "Arbën Krasniqi", position: "Lead teacher" }] })
    expect(users.getUsersWithWorkTrackingAndDepartment).toHaveBeenCalledWith(TENANT)
  })

  it("refuses without staff access and limits own_only to self", async () => {
    users.getUsersWithWorkTrackingAndDepartment.mockResolvedValue(roster)
    expect(await AiAssistantService.findStaffMembers(TENANT, ME, "none", "arben")).toEqual({ permitted: false, matches: [] })
    expect((await AiAssistantService.findStaffMembers(TENANT, ME, "own_only", "arben")).matches).toEqual([])
    expect((await AiAssistantService.findStaffMembers(TENANT, ME, "own_only", "drita")).matches).toHaveLength(1)
  })

  it("caps at 5 matches", async () => {
    users.getUsersWithWorkTrackingAndDepartment.mockResolvedValue(
      Array.from({ length: 8 }, (_, i) => ({ id: `id${i}`, name: "Ana", lastname: `L${i}`, position_name: null })),
    )
    expect((await AiAssistantService.findStaffMembers(TENANT, ME, "view", "ana")).matches).toHaveLength(5)
  })

  it("nameMatches requires every query token", () => {
    expect(nameMatches("arben kras", "Arbën Krasniqi")).toBe(true)
    expect(nameMatches("arben b", "Arbën Krasniqi")).toBe(false)
  })
})

describe("show_link resolution", () => {
  it("links an Admin to the employee's salary tab", async () => {
    repo.staffExists.mockResolvedValue(true)
    const r = await AiAssistantService.resolveShowLink(TENANT, ME, levels({ staff: "full" }), "staff.salary.change", ARBEN)
    expect(r).toEqual({ ok: true, link: { knowledge_id: "staff.salary.change", label: expect.any(String), href: `/dashboard/staff/${ARBEN}?tab=Salary` } })
    expect(repo.staffExists).toHaveBeenCalledWith(TENANT, ARBEN)
  })

  it("refuses the link for roles without the required access", async () => {
    repo.staffExists.mockResolvedValue(true)
    expect(await AiAssistantService.resolveShowLink(TENANT, ME, levels({ staff: "none" }), "staff.salary.change", ARBEN))
      .toEqual({ ok: false, reason: "not_permitted" })
    // own_only can't do "full" actions even on themselves, and can't touch others' records
    expect((await AiAssistantService.resolveShowLink(TENANT, ME, levels({ staff: "own_only" }), "staff.salary.change", ME)).ok).toBe(false)
    expect((await AiAssistantService.resolveShowLink(TENANT, ME, levels({ staff: "own_only" }), "staff.leave.request", ARBEN)).ok).toBe(false)
    expect((await AiAssistantService.resolveShowLink(TENANT, ME, levels({ staff: "own_only" }), "staff.leave.request", ME)).ok).toBe(true)
  })

  it("rejects staff ids from another tenant", async () => {
    repo.staffExists.mockResolvedValue(false)
    expect(await AiAssistantService.resolveShowLink(TENANT, ME, levels({ staff: "full" }), "staff.salary.change", ARBEN))
      .toEqual({ ok: false, reason: "staff_not_found" })
  })

  it("never links coming-soon or unknown entries", async () => {
    const all = levels(Object.fromEntries(RESOURCES.map((r) => [r.key, "full"])))
    expect(await AiAssistantService.resolveShowLink(TENANT, ME, all, "billing.invoices", null)).toEqual({ ok: false, reason: "coming_soon" })
    expect(await AiAssistantService.resolveShowLink(TENANT, ME, all, "nope", null)).toEqual({ ok: false, reason: "unknown_entry" })
  })

  it("falls back to the list page for class links (no classId lookup in v1)", async () => {
    const r = await AiAssistantService.resolveShowLink(TENANT, ME, levels({ classes: "edit" }), "classes.waitlist.add", null)
    expect(r).toMatchObject({ ok: true, link: { href: "/dashboard/classes" } })
  })
})
