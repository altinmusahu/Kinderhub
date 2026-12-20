import { describe, it, expect, vi } from "vitest"

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }))
import { completedMonths, computePriority, DEFAULT_PRIORITY_WEIGHTS } from "@/lib/enrollment-priority"
import { TENANT_SETTINGS } from "@/app/api/modules/tenant_settings/tenant_settings.validation"
import { comparePipeline } from "@/app/api/modules/waitlist/waitlist.service"
import type { PipelineEntry } from "@/app/api/modules/waitlist/waitlist.types"

const TODAY = "2026-12-20"
const entry = (over: Partial<Parameters<typeof computePriority>[0]> = {}) => ({
  sibling_enrolled: false, employer_partner: false, created_at: TODAY, desired_days: null, ...over,
})
const points = (b: ReturnType<typeof computePriority>, factor: string) => b.parts.find((p) => p.factor === factor)?.points

describe("completedMonths", () => {
  it("counts full months only", () => {
    expect(completedMonths("2026-01-20", "2026-12-20")).toBe(11)
    expect(completedMonths("2026-01-21", "2026-12-20")).toBe(10)
    expect(completedMonths("2026-12-01T09:00:00Z", "2026-12-20")).toBe(0)
  })
  it("is never negative", () => {
    expect(completedMonths("2027-03-01", "2026-12-20")).toBe(0)
  })
})

describe("computePriority", () => {
  it("is zero for a new enquiry without factors, with all four parts listed", () => {
    const b = computePriority(entry(), DEFAULT_PRIORITY_WEIGHTS, TODAY)
    expect(b.total).toBe(0)
    expect(b.parts.map((p) => p.factor)).toEqual(["sibling_enrolled", "employer_partner", "waiting_time", "care_percentage"])
  })

  it("adds the sibling and partner-employer weights", () => {
    const b = computePriority(entry({ sibling_enrolled: true, employer_partner: true }), DEFAULT_PRIORITY_WEIGHTS, TODAY)
    expect(points(b, "sibling_enrolled")).toBe(30)
    expect(points(b, "employer_partner")).toBe(20)
    expect(b.total).toBe(50)
  })

  it("gives points per full month on the list, capped", () => {
    const six = computePriority(entry({ created_at: "2026-06-20" }), DEFAULT_PRIORITY_WEIGHTS, TODAY)
    expect(points(six, "waiting_time")).toBe(12)
    const long = computePriority(entry({ created_at: "2020-01-01" }), DEFAULT_PRIORITY_WEIGHTS, TODAY)
    expect(points(long, "waiting_time")).toBe(24 * 2)
    expect(long.parts.find((p) => p.factor === "waiting_time")?.detail).toMatch(/max 24 counted/)
  })

  it("gives points per full 10% of care requested", () => {
    const b = computePriority(entry({ desired_days: { Monday: "full", Tuesday: "full", Wednesday: "half_am" } }), DEFAULT_PRIORITY_WEIGHTS, TODAY)
    expect(points(b, "care_percentage")).toBe(5) // 50%
    const odd = computePriority(entry({ desired_days: { Monday: "half_pm" } }), DEFAULT_PRIORITY_WEIGHTS, TODAY)
    expect(points(odd, "care_percentage")).toBe(1) // 10%
  })

  it("follows the tenant's weights and day units", () => {
    const weights = { sibling_enrolled: 100, employer_partner: 0, per_month_waiting: 5, max_waiting_months: 3, per_10_percent_care: 2 }
    const units = { full: 1, half_am: 0.5, half_pm: 0.5, full_week_units: 4 }
    const b = computePriority(
      entry({ sibling_enrolled: true, employer_partner: true, created_at: "2026-01-01", desired_days: { Monday: "full", Tuesday: "full" } }),
      weights, TODAY, units,
    )
    expect(b.parts.map((p) => p.points)).toEqual([100, 0, 15, 10])
    expect(b.total).toBe(125)
  })

  it("total is always the sum of the parts shown", () => {
    const b = computePriority(entry({ sibling_enrolled: true, created_at: "2025-03-04", desired_days: { Friday: "full" } }), DEFAULT_PRIORITY_WEIGHTS, TODAY)
    expect(b.total).toBe(b.parts.reduce((s, p) => s + p.points, 0))
  })
})

describe("priority weights setting", () => {
  const schema = TENANT_SETTINGS["enrollment.priority_weights"].schema
  it("defaults to the documented weights", () => {
    expect(TENANT_SETTINGS["enrollment.priority_weights"].default).toEqual(DEFAULT_PRIORITY_WEIGHTS)
  })
  it("rejects negative or unknown weights", () => {
    expect(schema.safeParse({ ...DEFAULT_PRIORITY_WEIGHTS, sibling_enrolled: -1 }).success).toBe(false)
    expect(schema.safeParse({ ...DEFAULT_PRIORITY_WEIGHTS, extra: 1 }).success).toBe(false)
  })
})

describe("pipeline order", () => {
  const p = (stage: PipelineEntry["stage"], total: number, created_at: string) =>
    ({ stage, created_at, priority: { total, parts: [] } }) as unknown as PipelineEntry
  it("sorts by stage, then highest score, then longest waiting", () => {
    const rows = [p("offered", 90, "2026-01-01"), p("enquiry", 10, "2026-05-01"), p("enquiry", 40, "2026-06-01"), p("enquiry", 10, "2026-02-01")]
    expect(rows.sort(comparePipeline).map((r) => `${r.stage}:${r.priority.total}:${r.created_at.slice(5, 7)}`))
      .toEqual(["enquiry:40:06", "enquiry:10:02", "enquiry:10:05", "offered:90:01"])
  })
})
