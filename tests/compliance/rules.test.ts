import { describe, it, expect } from "vitest"
import {
  DEFAULT_COMPLIANCE_RULES, addMonths, countIssues, defaultExpiry, dueEvents, itemStatus, latestByType, requiredTypesFor, staffStatus,
  type CheckItemLite, type ComplianceRules,
} from "@/lib/staff-compliance"
import { complianceRulesSchema, createItemSchema, updateItemSchema } from "@/app/api/modules/staff_compliance/staff_compliance.validation"

const ROLE = "11111111-1111-4111-8111-111111111111"
const rules: ComplianceRules = {
  ...DEFAULT_COMPLIANCE_RULES,
  required_for_all: ["criminal_record_extract"],
  required_by_role: [{ role_id: ROLE, types: ["diploma", "pediatric_first_aid"] }],
}
const TODAY = "2027-03-01"
let n = 0
const item = (p: Partial<CheckItemLite>): CheckItemLite =>
  ({ id: `i${++n}`, user_id: "u1", type: "first_aid", issued_on: "2026-01-01", expires_on: null, verified_at: "2026-01-02T08:00:00Z", ...p })

describe("required checks per role", () => {
  it("everyone's checks plus the role's, in catalogue order", () => {
    expect(requiredTypesFor(rules, ROLE)).toEqual(["diploma", "pediatric_first_aid", "criminal_record_extract"])
    expect(requiredTypesFor(rules, null)).toEqual(["criminal_record_extract"])
    expect(requiredTypesFor(rules, "other-role")).toEqual(["criminal_record_extract"])
  })
})

describe("renewal intervals", () => {
  it("adds calendar months, clamping to the month's end", () => {
    expect(addMonths("2025-01-31", 1)).toBe("2025-02-28")
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29")
    expect(addMonths("2025-11-15", 24)).toBe("2027-11-15")
  })
  it("expiry from the rule; none when the type has no interval", () => {
    expect(defaultExpiry(rules, "first_aid", "2025-03-10")).toBe("2027-03-10")
    expect(defaultExpiry(rules, "criminal_record_extract", "2025-03-10")).toBe("2028-03-10")
    expect(defaultExpiry(rules, "diploma", "2025-03-10")).toBeNull()
  })
})

describe("status of one check", () => {
  it("expired / not verified / expiring within 60 days / ok", () => {
    expect(itemStatus(item({ expires_on: "2027-02-28" }), TODAY, rules)).toBe("expired")
    expect(itemStatus(item({ expires_on: "2027-02-28", verified_at: null }), TODAY, rules)).toBe("expired")
    expect(itemStatus(item({ expires_on: "2028-01-01", verified_at: null }), TODAY, rules)).toBe("unverified")
    expect(itemStatus(item({ expires_on: "2027-04-30" }), TODAY, rules)).toBe("expiring") // day 60
    expect(itemStatus(item({ expires_on: "2027-05-01" }), TODAY, rules)).toBe("ok") // day 61
    expect(itemStatus(item({ expires_on: "2027-03-01" }), TODAY, rules)).toBe("expiring") // due today = still valid
    expect(itemStatus(item({ expires_on: null }), TODAY, rules)).toBe("ok")
  })
  it("a renewal (later issue date) replaces the old check", () => {
    const old = item({ type: "first_aid", issued_on: "2024-01-01", expires_on: "2026-01-01" })
    const renewed = item({ type: "first_aid", issued_on: "2026-02-01", expires_on: "2028-02-01" })
    expect(latestByType([old, renewed]).get("first_aid")?.id).toBe(renewed.id)
    expect(latestByType([renewed, old]).get("first_aid")?.id).toBe(renewed.id)
  })
})

describe("a staff member's status", () => {
  it("missing required checks, optional extras, worst status wins", () => {
    const items = [
      item({ type: "criminal_record_extract", issued_on: "2026-06-01", expires_on: "2029-06-01" }),
      item({ type: "diploma", issued_on: "2020-06-01" }),
      item({ type: "food_hygiene", issued_on: "2025-01-01", expires_on: "2027-03-20" }),
      item({ user_id: "someone-else", type: "pediatric_first_aid" }),
    ]
    const s = staffStatus({ id: "u1", role_id: ROLE }, items, rules, TODAY)
    expect(s.lines.map((l) => [l.type, l.required, l.status])).toEqual([
      ["diploma", true, "ok"],
      ["pediatric_first_aid", true, "missing"],
      ["criminal_record_extract", true, "ok"],
      ["food_hygiene", false, "expiring"],
    ])
    expect(s.status).toBe("missing")
    expect(countIssues([s])).toEqual({ expiring: 1, unverified: 0, missing: 1, expired: 0 })
  })

  it("daily-job milestones have stable keys; a renewal starts a new cycle", () => {
    const old = item({ id: "old", type: "criminal_record_extract", issued_on: "2024-01-01", expires_on: "2027-01-01" })
    const s1 = staffStatus({ id: "u1", role_id: null }, [old], rules, TODAY)
    expect(dueEvents(s1)).toEqual([{ key: "compliance:old:expired", user_id: "u1", type: "criminal_record_extract", kind: "expired", due: "2027-01-01" }])
    const renewed = item({ id: "new", type: "criminal_record_extract", issued_on: "2027-02-20", expires_on: "2030-02-20" })
    expect(dueEvents(staffStatus({ id: "u1", role_id: null }, [old, renewed], rules, TODAY))).toEqual([])
    expect(dueEvents(staffStatus({ id: "u2", role_id: null }, [], rules, TODAY)).map((e) => e.key)).toEqual(["compliance:missing:u2:criminal_record_extract"])
  })

  it("not verified is not sent to the staff member (managers' digest only)", () => {
    const s = staffStatus({ id: "u1", role_id: null }, [item({ type: "criminal_record_extract", verified_at: null })], rules, TODAY)
    expect(s.lines[0].status).toBe("unverified")
    expect(dueEvents(s)).toEqual([])
  })
})

describe("validation", () => {
  const base = { issued_on: "2026-05-01" }
  it("criminal-record checks: result required, no notes", () => {
    expect(createItemSchema.safeParse({ type: "criminal_record_extract", ...base, result: "no_entries" }).success).toBe(true)
    expect(createItemSchema.safeParse({ type: "criminal_record_extract", ...base }).success).toBe(false)
    expect(createItemSchema.safeParse({ type: "special_criminal_record_extract", ...base, result: "entries_reviewed", notes: "Entry from 2019" }).success).toBe(false)
    expect(createItemSchema.safeParse({ type: "criminal_record_extract", ...base, result: "no_entries", verified: false }).success).toBe(false)
  })
  it("other checks: no result; expiry not before issue; no AHV numbers in text", () => {
    expect(createItemSchema.safeParse({ type: "first_aid", ...base, result: "no_entries" }).success).toBe(false)
    expect(createItemSchema.safeParse({ type: "first_aid", ...base, expires_on: "2026-04-30" }).success).toBe(false)
    expect(createItemSchema.safeParse({ type: "work_permit", ...base, notes: "AHV 756.1234.5678.97" }).success).toBe(false)
    expect(createItemSchema.safeParse({ type: "other", ...base, title: "Course 7561234567897" }).success).toBe(false)
    expect(createItemSchema.safeParse({ type: "first_aid", ...base, notes: "SRK course, 8h" }).success).toBe(true)
  })
  it("the type can't be changed by an update", () => {
    expect(updateItemSchema.safeParse({ type: "diploma" }).success).toBe(false)
    expect(updateItemSchema.safeParse({}).success).toBe(false)
  })
  it("rules: unknown types and duplicate roles are refused", () => {
    expect(complianceRulesSchema.safeParse(DEFAULT_COMPLIANCE_RULES).success).toBe(true)
    expect(complianceRulesSchema.safeParse({ ...DEFAULT_COMPLIANCE_RULES, required_for_all: ["driving_licence"] }).success).toBe(false)
    expect(complianceRulesSchema.safeParse({ ...DEFAULT_COMPLIANCE_RULES, required_by_role: [{ role_id: ROLE, types: [] }, { role_id: ROLE, types: [] }] }).success).toBe(false)
  })
})
