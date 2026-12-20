import { describe, it, expect } from "vitest"
import { draftFamilyInvoice, chooseTariff, type FamilyRunInput, type RunBooking, type RunTariff } from "@/lib/billing/run"
import { lineAmount } from "@/lib/billing/money"
import { DEFAULT_BILLING_RULES, type BillingRules } from "@/lib/billing/settings"
import { DEFAULT_DAY_UNITS } from "@/lib/bookings"

// March 2027: Monday 1st, 23 weekdays. February 2027: 20 weekdays.
const CHF = "chf"
const FULL_WEEK = { Monday: "full", Tuesday: "full", Wednesday: "full", Thursday: "full", Friday: "full" } as const

const booking = (p: Partial<RunBooking> = {}): RunBooking => ({
  id: "b1", kid_id: "k1", class_id: "c1", valid_from: "2026-08-01", valid_until: null, days: { ...FULL_WEEK }, care_percentage: 100, ...p,
})
const tariff = (p: Partial<RunTariff> = {}): RunTariff => ({
  id: "t1", name: "Full-time", unit: "day", price_minor: 12_000, currency_id: CHF, valid_from: "2026-01-01", valid_until: null,
  location_id: null, age_band: null, income_bands: null, ...p,
})
const rules = (p: Partial<BillingRules> = {}): BillingRules => ({ ...DEFAULT_BILLING_RULES, ...p })

function input(p: Partial<FamilyRunInput> = {}): FamilyRunInput {
  return {
    family: { id: "f1", name: "Meier", plan: "Full-time" },
    kids: [{ id: "k1", name: "Mia", date_of_birth: "2024-05-01" }, { id: "k2", name: "Noah", date_of_birth: "2025-01-10" }],
    bookings: [booking()],
    classes: new Map([["c1", { id: "c1", location_id: "loc1", schedule: null }]]),
    contracts: new Map(),
    tariffs: [tariff()],
    absences: new Map(),
    month: "2027-03",
    currency_id: CHF,
    rules: rules(),
    units: DEFAULT_DAY_UNITS,
    vat: { enabled: false, rate_percent: 8.1 },
    ...p,
  }
}

function expectConsistent(lines: { quantity: number; unit_price_minor: number; amount_minor: number }[]) {
  for (const l of lines) {
    expect(Number.isInteger(l.amount_minor)).toBe(true)
    expect(Math.round(l.quantity * 10_000) / 10_000).toBe(l.quantity)
    expect(l.amount_minor).toBe(lineAmount(l.quantity, l.unit_price_minor)) // = the billing_lines check
  }
}

describe("monthly run: tuition", () => {
  it("bills a signed contract's monthly fee for a full month", () => {
    const d = draftFamilyInvoice(input({ contracts: new Map([["b1", { booking_id: "b1", monthly_fee_minor: 200_000, currency_id: CHF }]]) }))
    expect(d.lines).toHaveLength(1)
    expect(d.lines[0]).toMatchObject({ line_type: "tuition", quantity: 1, unit_price_minor: 200_000, amount_minor: 200_000 })
    expect(d.total_minor).toBe(200_000)
    expect(d.billable).toBe(true)
  })

  it("pro-rates a booking that starts mid-month by booked days (13 of 23)", () => {
    const d = draftFamilyInvoice(input({
      bookings: [booking({ valid_from: "2027-03-15" })],
      contracts: new Map([["b1", { booking_id: "b1", monthly_fee_minor: 200_000, currency_id: CHF }]]),
    }))
    expect(d.lines[0].quantity).toBe(0.5652)
    expect(d.lines[0].amount_minor).toBe(113_040)
    expect(d.lines[0].description).toContain("57 % of the month")
    expectConsistent(d.lines)
  })

  it("prices a day tariff by booked day units (half days count 0.5)", () => {
    const d = draftFamilyInvoice(input({ bookings: [booking({ days: { Monday: "full", Wednesday: "full", Friday: "half_am" } })] }))
    // 5 Mondays + 5 Wednesdays + 4 Fridays × 0.5 = 12 units
    expect(d.lines[0]).toMatchObject({ quantity: 12, unit_price_minor: 12_000, amount_minor: 144_000 })
  })

  it("scales a percentage_month tariff by care percentage", () => {
    const d = draftFamilyInvoice(input({
      bookings: [booking({ care_percentage: 60, days: { Monday: "full", Tuesday: "full", Wednesday: "half_am" } })],
      tariffs: [tariff({ unit: "percentage_month", price_minor: 250_000 })],
    }))
    expect(d.lines[0]).toMatchObject({ quantity: 0.6, amount_minor: 150_000 })
  })

  it("half_day tariffs count two half days per full day", () => {
    const d = draftFamilyInvoice(input({ bookings: [booking({ days: { Monday: "full" } })], tariffs: [tariff({ unit: "half_day", price_minor: 5_000 })] }))
    expect(d.lines[0]).toMatchObject({ quantity: 10, amount_minor: 50_000 })
  })

  it("uses the class schedule: closed weekdays are not billed", () => {
    const d = draftFamilyInvoice(input({ classes: new Map([["c1", { id: "c1", location_id: null, schedule: { Monday: {}, Tuesday: {} } }]]) }))
    expect(d.lines[0].quantity).toBe(10) // 5 Mondays + 5 Tuesdays
  })

  it("warns and doesn't bill when no tariff fits", () => {
    const d = draftFamilyInvoice(input({ tariffs: [tariff({ currency_id: "eur" })] }))
    expect(d.lines).toHaveLength(0)
    expect(d.billable).toBe(false)
    expect(d.warnings[0]).toMatch(/no tariff fits/)
  })

  it("flags a migrated tariff without price, and income bands not applied", () => {
    const d = draftFamilyInvoice(input({ tariffs: [tariff({ price_minor: 0, income_bands: [{ label: "A", max_income_minor: 5_000_000, price_minor: 8_000 }] })] }))
    expect(d.warnings).toEqual(expect.arrayContaining([expect.stringMatching(/no price yet/), expect.stringMatching(/income bands/)]))
    expect(d.billable).toBe(false)
  })
})

describe("chooseTariff", () => {
  const base = { plan: "Full-time", location_id: "loc1", age_months: 30, date: "2027-03-01", currency_id: CHF }
  it("prefers the tariff named like the family's plan", () => {
    const named = tariff({ id: "named" })
    const specific = tariff({ id: "specific", name: "Toddlers Zürich", location_id: "loc1", age_band: { min_months: 18, max_months: 36 } })
    expect(chooseTariff([specific, named], base)).toEqual({ tariff: named, via: "plan" })
  })
  it("otherwise the most specific (location, then age band), then the newest", () => {
    const general = tariff({ id: "general", name: "Standard" })
    const loc = tariff({ id: "loc", name: "Zürich", location_id: "loc1" })
    const newer = tariff({ id: "newer", name: "Zürich 2027", location_id: "loc1", valid_from: "2027-01-01" })
    expect(chooseTariff([general, loc, newer], { ...base, plan: "Other" }).tariff?.id).toBe("newer")
  })
  it("skips expired tariffs, other locations and age bands that don't fit", () => {
    const ts = [
      tariff({ id: "old", valid_until: "2027-02-28" }),
      tariff({ id: "other", location_id: "loc2" }),
      tariff({ id: "babies", age_band: { min_months: 0, max_months: 18 } }),
    ]
    expect(chooseTariff(ts, base).tariff).toBeNull()
  })
})

describe("monthly run: discounts, meals, absences, VAT", () => {
  const twoKids = () => input({
    bookings: [booking(), booking({ id: "b2", kid_id: "k2", days: { Monday: "full", Tuesday: "full" } })],
    rules: rules({ sibling_discount: { enabled: true, second_child_percent: 10, third_plus_percent: 20 } }),
  })

  it("gives the sibling discount on the child with the lower tuition", () => {
    const d = draftFamilyInvoice(twoKids())
    const disc = d.lines.find((l) => l.line_type === "discount")!
    // Noah: 10 days × 120.00 = 1200.00 → 10 % = 120.00
    expect(disc).toMatchObject({ kid_id: "k2", amount_minor: -12_000, quantity: 1 })
    expect(d.subtotal_minor).toBe(23 * 12_000 + 10 * 12_000 - 12_000)
    expectConsistent(d.lines)
  })

  it("adds a meal line per booked day of the chosen kinds", () => {
    const d = draftFamilyInvoice(input({ rules: rules({ meals: { price_per_day_minor: 1_050, on: ["full"] } }) }))
    expect(d.lines.find((l) => l.line_type === "meal")).toMatchObject({ quantity: 23, amount_minor: 24_150 })
  })

  it("credits a long absence of the previous month at the configured percentage", () => {
    const absent = new Set(["2027-02-01", "2027-02-02", "2027-02-03", "2027-02-04", "2027-02-05", "2027-02-08", "2027-02-09", "2027-02-10", "2027-02-11", "2027-02-12"])
    const d = draftFamilyInvoice(input({
      contracts: new Map([["b1", { booking_id: "b1", monthly_fee_minor: 200_000, currency_id: CHF }]]),
      absences: new Map([["k1", absent]]),
      rules: rules({ absence: { enabled: true, min_consecutive_days: 10, credit_percent: 50 } }),
    }))
    // February: 20 booked days → 10'000 per day; 10 days × 50 %
    expect(d.lines.find((l) => l.line_type === "discount")).toMatchObject({ amount_minor: -50_000 })
    expect(d.total_minor).toBe(150_000)
  })

  it("ignores absences shorter than the minimum run", () => {
    const d = draftFamilyInvoice(input({
      absences: new Map([["k1", new Set(["2027-02-01", "2027-02-02", "2027-02-03"])]]),
      rules: rules({ absence: { enabled: true, min_consecutive_days: 10, credit_percent: 50 } }),
    }))
    expect(d.lines.some((l) => l.line_type === "discount")).toBe(false)
  })

  it("adds VAT on the subtotal when enabled", () => {
    const d = draftFamilyInvoice(input({ vat: { enabled: true, rate_percent: 8.1 } }))
    expect(d.subtotal_minor).toBe(276_000)
    expect(d.vat_minor).toBe(22_356)
    expect(d.total_minor).toBe(298_356)
  })

  it("doesn't create an invoice when credits exceed charges", () => {
    const absent = new Set<string>()
    for (let day = 1; day <= 28; day++) absent.add(`2027-02-${String(day).padStart(2, "0")}`)
    const d = draftFamilyInvoice(input({
      bookings: [booking({ valid_until: "2027-03-02" })],
      contracts: new Map([["b1", { booking_id: "b1", monthly_fee_minor: 200_000, currency_id: CHF }]]),
      absences: new Map([["k1", absent]]),
      rules: rules({ absence: { enabled: true, min_consecutive_days: 5, credit_percent: 100 } }),
    }))
    expect(d.subtotal_minor).toBeLessThan(0)
    expect(d.billable).toBe(false)
  })
})
