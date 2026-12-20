import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }))

const TENANT = "11111111-1111-4111-8111-111111111111"
const CONTRACT = "44444444-4444-4444-8444-444444444444"
const KID = "55555555-5555-4555-8555-555555555555"
const FAMILY = "66666666-6666-4666-8666-666666666666"
const BOOKING = "77777777-7777-4777-8777-777777777777"
const CLASS = "33333333-3333-4333-8333-333333333333"
const MUM = "88888888-8888-4888-8888-888888888888"
const DAD = "99999999-9999-4999-8999-999999999999"
const TOKEN = "t".repeat(43)

const state = vi.hoisted(() => ({
  signatures: [] as { contract_id: string; parent_id: string; signed_name: string; signed_at: string; ip: string | null }[],
  status: "sent",
  tokenParent: "",
}))

const repo = vi.hoisted(() => ({
  findById: vi.fn(),
  guardians: vi.fn(),
  signatures: vi.fn(),
  insertSignature: vi.fn(),
  updateIfStatus: vi.fn(),
  update: vi.fn(),
  setKidEnrolled: vi.fn(),
  setFamilyActiveIfProspect: vi.fn(),
  downloadText: vi.fn(),
  storeSignedCopy: vi.fn(),
  ownerAdminRoleIds: vi.fn(),
  currency: vi.fn(),
  tenantName: vi.fn(),
}))
vi.mock("@/app/api/modules/contracts/contracts.repository", () => ({ ContractsRepository: repo }))

const tokens = vi.hoisted(() => ({ verify: vi.fn(), consume: vi.fn(), issue: vi.fn() }))
vi.mock("@/app/api/modules/parent_action_tokens/parent_action_tokens.service", () => ({ ParentActionTokensService: tokens }))

const bookingsRepo = vi.hoisted(() => ({ findById: vi.fn(), deletePlanned: vi.fn(), findClass: vi.fn(), activeForClass: vi.fn() }))
vi.mock("@/app/api/modules/kid_bookings/kid_bookings.repository", () => ({ KidBookingsRepository: bookingsRepo }))
const bookings = vi.hoisted(() => ({ save: vi.fn() }))
vi.mock("@/app/api/modules/kid_bookings/kid_bookings.service", () => ({ KidBookingsService: bookings }))

const waitlist = vi.hoisted(() => ({ advanceForKid: vi.fn(), get: vi.fn() }))
vi.mock("@/app/api/modules/waitlist/waitlist.service", () => ({ WaitlistService: waitlist }))

const notifications = vi.hoisted(() => ({ create: vi.fn() }))
vi.mock("@/app/api/modules/notifications/notifications.service", () => ({ NotificationsService: notifications }))
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(async () => ({ sent: true })) }))
vi.mock("@/app/api/modules/contract_templates/contract_templates.repository", () => ({ ContractTemplatesRepository: { findById: vi.fn() } }))

import { ConsentService } from "@/app/api/modules/kid_consents/kid_consents.service"
import { ContractsService, allSigned, buildContractVars, formatMoney } from "@/app/api/modules/contracts/contracts.service"
import { normaliseContractStatus } from "@/app/api/modules/contracts/contracts.types"

const contract = () => ({
  id: CONTRACT, tenant_id: TENANT, family_id: FAMILY, kid_id: KID, template_id: "t", contract_number: "KH-1",
  generated_pdf: `${TENANT}/KH-1.txt`, status: state.status, valid_from: "2027-01-01", valid_until: null, created_at: "2026-12-01",
  booking_id: BOOKING, sent_at: "2026-12-01", signed_at: null, signed_document_id: null, monthly_fee_minor: 185000, currency_id: null,
  family_name: "Keller", kid_firstname: "Mia", kid_lastname: "Keller", template_name: "Standard",
})
const record = (parent: string) => ({
  id: "tok", tenant_id: TENANT, parent_id: parent, purpose: "contract_sign", entity_type: "contract", entity_id: CONTRACT,
  expires_at: "2027-01-01T00:00:00Z", used_at: null, used_ip: null, used_user_agent: null, created_at: "2026-12-01",
})
const NOW = new Date("2026-12-20T10:00:00Z")

function sign(parent: string, name = "Anna Keller") {
  state.tokenParent = parent
  return ContractsService.signByToken({ token: TOKEN, signed_name: name, agree: true }, { ip: "203.0.113.9", userAgent: "UA" }, NOW)
}

beforeEach(() => {
  vi.clearAllMocks()
  state.signatures = []
  state.status = "sent"
  repo.findById.mockImplementation(async () => contract())
  repo.guardians.mockResolvedValue([
    { id: MUM, firstname: "Anna", lastname: "Keller", email: "a@example.org" },
    { id: DAD, firstname: "Ben", lastname: "Keller", email: null },
  ])
  repo.signatures.mockImplementation(async () => state.signatures)
  repo.insertSignature.mockImplementation(async (row: (typeof state.signatures)[number]) => {
    if (state.signatures.some((s) => s.parent_id === row.parent_id)) return false
    state.signatures.push(row)
    return true
  })
  repo.updateIfStatus.mockImplementation(async (_id: string, _t: string, from: readonly string[], patch: { status?: string }) => {
    if (!from.includes(state.status)) return false
    if (patch.status) state.status = patch.status
    return true
  })
  repo.downloadText.mockResolvedValue("Contract body")
  repo.storeSignedCopy.mockResolvedValue("doc-1")
  repo.ownerAdminRoleIds.mockResolvedValue(["role-owner"])
  tokens.verify.mockImplementation(async () => ({ status: "valid", record: record(state.tokenParent) }))
  tokens.consume.mockImplementation(async () => ({ status: "consumed", record: record(state.tokenParent) }))
  bookingsRepo.findById.mockResolvedValue({ id: BOOKING, kid_id: KID, class_id: CLASS, status: "planned", valid_from: "2027-01-01", valid_until: null, days: { Monday: "full" } })
  bookings.save.mockResolvedValue({ booking: { id: BOOKING }, overridden: false })
  notifications.create.mockResolvedValue({})
})

describe("contract signing (simple electronic signature)", () => {
  it("signs with optional choices in a single transaction bound to the contract child", async () => {
    state.tokenParent = MUM
    const decisions = [{ purpose_key: "sunscreen", purpose_version: 1, status: "denied" }]
    const submit = vi.spyOn(ConsentService, "submit").mockResolvedValueOnce(true)
    try {
      const result = await ContractsService.signByToken({
        token: TOKEN, signed_name: "Anna Keller", agree: true, decisions, language: "de",
      }, {}, NOW)
      expect(result.status).toBe("partially_signed")
      expect(submit).toHaveBeenCalledWith({
        tenantId: TENANT, kidId: KID, decisions, language: "de", token: TOKEN, signedName: "Anna Keller", context: {},
      })
      expect(tokens.consume).not.toHaveBeenCalled()
      expect(repo.insertSignature).not.toHaveBeenCalled()
    } finally { submit.mockRestore() }
  })

  it("first guardian: records the signature, contract becomes partially signed, nothing is activated", async () => {
    await expect(sign(MUM)).resolves.toEqual({ status: "partially_signed" })
    expect(state.signatures).toEqual([expect.objectContaining({ parent_id: MUM, signed_name: "Anna Keller", ip: "203.0.113.9", contract_id: CONTRACT })])
    expect(state.status).toBe("partially_signed")
    expect(bookings.save).not.toHaveBeenCalled()
    expect(repo.setKidEnrolled).not.toHaveBeenCalled()
  })

  it("last guardian: contract signed, booking active, child enrolled, enquiry signed, copy stored, staff notified", async () => {
    await sign(MUM)
    await expect(sign(DAD, "Ben Keller")).resolves.toEqual({ status: "signed" })
    expect(state.status).toBe("signed")
    expect(bookings.save).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: TENANT, kidId: KID, bookingId: BOOKING, input: expect.objectContaining({ status: "active", class_id: CLASS }),
    }))
    expect(repo.setKidEnrolled).toHaveBeenCalledWith(TENANT, KID)
    expect(repo.setFamilyActiveIfProspect).toHaveBeenCalledWith(TENANT, FAMILY)
    expect(waitlist.advanceForKid).toHaveBeenCalledWith(TENANT, KID, "signed")
    const stored = repo.storeSignedCopy.mock.calls[0][0]
    expect(stored.text).toContain("not a qualified electronic signature under ZertES")
    expect(stored.text).toContain("Anna Keller")
    expect(stored.text).toContain("Ben Keller")
    expect(repo.update).toHaveBeenCalledWith(CONTRACT, TENANT, { signed_document_id: "doc-1" })
    expect(notifications.create).toHaveBeenCalledWith(expect.objectContaining({ type: "contract_signed", entityType: "kid", entityId: KID }))
  })

  it("a single guardian completes the contract alone", async () => {
    repo.guardians.mockResolvedValue([{ id: MUM, firstname: "Anna", lastname: "Keller", email: null }])
    await expect(sign(MUM)).resolves.toEqual({ status: "signed" })
    expect(bookings.save).toHaveBeenCalledTimes(1)
  })

  it("a guardian cannot sign twice", async () => {
    await sign(MUM)
    expect((await sign(MUM)).status).not.toMatch(/signed/)
    expect(state.signatures).toHaveLength(1)
  })

  it("a void contract can't be signed and the link is not used up", async () => {
    state.status = "void"
    expect((await sign(MUM)).status).toBe("not_open")
    expect(tokens.consume).not.toHaveBeenCalled()
    expect(state.signatures).toHaveLength(0)
  })

  it("someone who is not a guardian of the family can't sign", async () => {
    expect((await sign("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")).status).toBe("not_open")
    expect(tokens.consume).not.toHaveBeenCalled()
  })

  it("an expired or used link is refused", async () => {
    tokens.verify.mockResolvedValue({ status: "expired" })
    expect((await sign(MUM)).status).toBe("expired")
    expect(state.signatures).toHaveLength(0)
  })

  it("the activation problem is reported to staff, the signature still stands", async () => {
    repo.guardians.mockResolvedValue([{ id: MUM, firstname: "Anna", lastname: "Keller", email: null }])
    bookings.save.mockRejectedValue(new Error("Willow is full on Monday"))
    await expect(sign(MUM)).resolves.toEqual({ status: "signed" })
    expect(notifications.create).toHaveBeenCalledWith(expect.objectContaining({
      title: expect.stringContaining("needs attention"), body: expect.stringContaining("booking could not be activated"),
    }))
  })

  it("requires the typed name and the agreement", async () => {
    await expect(ContractsService.signByToken({ token: TOKEN, signed_name: "A", agree: true }, {}, NOW)).rejects.toThrow()
    await expect(ContractsService.signByToken({ token: TOKEN, signed_name: "Anna", agree: false }, {}, NOW)).rejects.toThrow()
  })
})

describe("contract helpers", () => {
  it("allSigned needs every required guardian", () => {
    expect(allSigned([{ parent_id: "a" }, { parent_id: "b" }], ["a"])).toBe(false)
    expect(allSigned([{ parent_id: "a" }, { parent_id: "b" }], ["b", "a"])).toBe(true)
    expect(allSigned([], ["a"])).toBe(false)
  })
  it("formats fees from minor units", () => {
    expect(formatMoney(185050, "CHF")).toMatch(/^CHF 1.850\.50$/)
    expect(formatMoney(null, "CHF")).toBeNull()
  })
  it("fills the new template variables", () => {
    const v = buildContractVars({
      family_name: "Keller", kid_name: "Mia Keller", valid_from: "2027-01-04", valid_until: null,
      days: { Monday: "full", Wednesday: "half_am" }, care_percentage: 30, monthly_fee: "CHF 900.00", guardian_names: ["Anna Keller", "Ben Keller"],
    })
    expect(v).toMatchObject({
      valid_from: "04/01/2027", valid_until: "open-ended", days: "Monday full day, Wednesday morning",
      care_percentage: "30%", monthly_fee: "CHF 900.00", guardian_names: "Anna Keller, Ben Keller",
    })
  })
  it("maps legacy contract statuses", () => {
    expect(normaliseContractStatus("Pending Signature")).toBe("sent")
    expect(normaliseContractStatus("Signed")).toBe("signed")
    expect(normaliseContractStatus("Cancelled")).toBe("void")
    expect(normaliseContractStatus("partially_signed")).toBe("partially_signed")
  })
})
