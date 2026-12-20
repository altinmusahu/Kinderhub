import { describe, it, expect } from "vitest"
import { draftFamilyInvoice, type FamilyRunInput, type RunBooking, type RunTariff } from "@/lib/billing/run"
import { careMismatches, type RunSubsidy } from "@/lib/billing/subsidy"
import { placeConfirmation } from "@/lib/billing/place-confirmation"
import { roundRatio, sumMinor } from "@/lib/billing/money"
import { DEFAULT_BILLING_RULES } from "@/lib/billing/settings"
import { DEFAULT_DAY_UNITS } from "@/lib/bookings"

// March 2027: Monday 1st, 23 weekdays.
const CHF = "chf"
const FULL_WEEK = { Monday: "full", Tuesday: "full", Wednesday: "full", Thursday: "full", Friday: "full" } as const
const booking = (p: Partial<RunBooking> = {}): RunBooking => ({ id: "b1", kid_id: "k1", class_id: "c1", valid_from: "2026-08-01", valid_until: null, days: { ...FULL_WEEK }, care_percentage: 100, ...p })
const tariff = (p: Partial<RunTariff> = {}): RunTariff => ({ id: "t1", name: "Full-time", unit: "day", price_minor: 12_000, currency_id: CHF, valid_from: "2026-01-01", valid_until: null, location_id: null, age_band: null, income_bands: null, ...p })
const subsidy = (p: Partial<RunSubsidy> = {}): RunSubsidy => ({
  id: "s1", kid_id: "k1", program_id: "p1", program_name: "Gutscheine Bern", booking_id: null, valid_from: "2026-08-01", valid_until: null,
  amount_type: "fixed_month", amount_minor: 80_000, currency_id: CHF, percent: null, reference_number: "2026-17", confirmed_care_percentage: null, status: "approved", ...p,
})
const contract200 = new Map([["b1", { booking_id: "b1", monthly_fee_minor: 200_000, currency_id: CHF }]])

function input(p: Partial<FamilyRunInput> = {}): FamilyRunInput {
  return {
    family: { id: "f1", name: "Meier", plan: "Full-time" },
    kids: [{ id: "k1", name: "Mia", date_of_birth: "2024-05-01" }, { id: "k2", name: "Noah", date_of_birth: "2025-01-10" }],
    bookings: [booking()], classes: new Map([["c1", { id: "c1", location_id: null, schedule: null }]]), contracts: contract200,
    tariffs: [tariff()], absences: new Map(), month: "2027-03", currency_id: CHF, rules: DEFAULT_BILLING_RULES, units: DEFAULT_DAY_UNITS,
    vat: { enabled: false, rate_percent: 8.1 }, subsidies: [subsidy()], ...p,
  }
}

const subsidyLines = (d: ReturnType<typeof draftFamilyInvoice>) => d.lines.filter((l) => l.line_type === "subsidy")

/** The acceptance rule, for every child: parent share + subsidies = care total, in integers. */
function expectExact(d: ReturnType<typeof draftFamilyInvoice>) {
  for (const k of d.subsidies) {
    const sub = sumMinor(k.items.map((i) => i.subsidy_minor))
    expect(Number.isInteger(k.parent_share_minor) && Number.isInteger(sub)).toBe(true)
    expect(k.parent_share_minor + sub).toBe(k.care_total_minor)
    expect(k.parent_share_minor).toBeGreaterThanOrEqual(0)
    const lines = subsidyLines(d).filter((l) => l.kid_id === k.kid_id)
    expect(-sumMinor(lines.map((l) => l.amount_minor))).toBe(sub)
    for (const l of lines) expect(l).toMatchObject({ quantity: 1, amount_minor: l.unit_price_minor })
  }
}

describe("roundRatio (the single rounding step)", () => {
  it("rounds half away from zero, exactly", () => {
    expect(roundRatio(BigInt(5), BigInt(2))).toBe(3)
    expect(roundRatio(BigInt(-5), BigInt(2))).toBe(-3)
    expect(roundRatio(BigInt(7), BigInt(3))).toBe(2)
    expect(roundRatio(BigInt(1), BigInt(3))).toBe(0)
    expect(roundRatio(BigInt(2), BigInt(-4))).toBe(-1)
  })
})

describe("subsidies in the monthly run", () => {
  it("fixed per month: a negative subsidy line; parent share + subsidy = care total", () => {
    const d = draftFamilyInvoice(input())
    expect(subsidyLines(d)).toEqual([expect.objectContaining({ kid_id: "k1", booking_id: "b1", kid_subsidy_id: "s1", amount_minor: -80_000, unit_price_minor: -80_000 })])
    expect(d.subsidies[0]).toMatchObject({ care_total_minor: 200_000, parent_share_minor: 120_000, items: [expect.objectContaining({ subsidy_minor: 80_000, program_id: "p1" })] })
    expect(d.total_minor).toBe(120_000)
    expectExact(d)
  })

  it("fixed per month, pro rata for a decision starting mid-month (13 of 23 booked days), rounded once", () => {
    const d = draftFamilyInvoice(input({ subsidies: [subsidy({ valid_from: "2027-03-15" })] }))
    // 80 000 × 13 / 23 = 45 217.39… → 45 217
    expect(d.subsidies[0].items[0].subsidy_minor).toBe(45_217)
    expect(d.subsidies[0].parent_share_minor).toBe(154_783)
    expectExact(d)
  })

  it("per booked day, half days count 0.5, half a Rappen rounds up", () => {
    const d = draftFamilyInvoice(input({
      contracts: new Map(), bookings: [booking({ days: { Monday: "full", Wednesday: "half_am" } })],
      subsidies: [subsidy({ amount_type: "per_day", amount_minor: 4_001 })],
    }))
    // 5 Mondays + 5 × 0.5 = 7.5 day units; 4 001 × 7.5 = 30 007.5 → 30 008
    expect(d.subsidies[0].items[0].subsidy_minor).toBe(30_008)
    expect(d.subsidies[0].care_total_minor).toBe(90_000)
    expectExact(d)
  })

  it("percentage of the care fee for the days in the decision's period", () => {
    const d = draftFamilyInvoice(input({ subsidies: [subsidy({ amount_type: "percentage", amount_minor: null, currency_id: null, percent: 37.5, valid_until: "2027-03-12" })] }))
    // 200 000 × 10/23 × 37.5 % = 32 608.69… → 32 609
    expect(d.subsidies[0].items[0].subsidy_minor).toBe(32_609)
    expectExact(d)
  })

  it("is capped at the child's care total (meals are not subsidised) and still billable at 0", () => {
    const d = draftFamilyInvoice(input({ subsidies: [subsidy({ amount_minor: 250_000 })] }))
    expect(d.subsidies[0]).toMatchObject({ care_total_minor: 200_000, parent_share_minor: 0, items: [expect.objectContaining({ subsidy_minor: 200_000, capped: true })] })
    expect(d.warnings.some((w) => /capped/.test(w))).toBe(true)
    expect(d).toMatchObject({ subtotal_minor: 0, billable: true })
    const meals = draftFamilyInvoice(input({ subsidies: [subsidy({ amount_minor: 250_000 })], rules: { ...DEFAULT_BILLING_RULES, meals: { price_per_day_minor: 1_000, on: ["full"] } } }))
    expect(meals.total_minor).toBe(23_000)
  })

  it("several decisions are capped together; the cap follows the sibling discount", () => {
    const d = draftFamilyInvoice(input({
      bookings: [booking(), booking({ id: "b2", kid_id: "k2" })],
      contracts: new Map([...contract200, ["b2", { booking_id: "b2", monthly_fee_minor: 150_000, currency_id: CHF }]]),
      rules: { ...DEFAULT_BILLING_RULES, sibling_discount: { enabled: true, second_child_percent: 10, third_plus_percent: 20 } },
      subsidies: [subsidy({ id: "s2", kid_id: "k2", amount_minor: 100_000 }), subsidy({ id: "s3", kid_id: "k2", program_id: "p2", program_name: "Kanton", amount_minor: 100_000, valid_from: "2026-09-01" })],
    }))
    const noah = d.subsidies.find((k) => k.kid_id === "k2")!
    // Noah: 150 000 − 15 000 sibling discount = 135 000 → 100 000 + 35 000 (capped)
    expect(noah).toMatchObject({ care_total_minor: 135_000, parent_share_minor: 0 })
    expect(noah.items.map((i) => i.subsidy_minor)).toEqual([100_000, 35_000])
    expectExact(d)
  })

  it("pending decisions are not deducted, with a warning", () => {
    const d = draftFamilyInvoice(input({ subsidies: [subsidy({ status: "pending" })] }))
    expect(subsidyLines(d)).toHaveLength(0)
    expect(d.warnings).toContainEqual(expect.stringMatching(/pending, not deducted/))
  })

  it("warns when the booked care % differs from the confirmed %", () => {
    const d = draftFamilyInvoice(input({ bookings: [booking({ care_percentage: 60 })], subsidies: [subsidy({ confirmed_care_percentage: 50 })] }))
    expect(d.warnings).toContainEqual("Mia: booked 60 % but Gutscheine Bern (ref 2026-17) confirms 50 %")
    expect(subsidyLines(d)).toHaveLength(1) // still deducted
  })

  it("only the booking the decision names", () => {
    const d = draftFamilyInvoice(input({
      bookings: [booking({ valid_until: "2027-03-14" }), booking({ id: "b2", valid_from: "2027-03-15" })],
      contracts: new Map([...contract200, ["b2", { booking_id: "b2", monthly_fee_minor: 200_000, currency_id: CHF }]]),
      subsidies: [subsidy({ booking_id: "b2" })],
    }))
    // b2 covers 13 of 23 booked days → 80 000 × 13/23
    expect(subsidyLines(d)[0]).toMatchObject({ booking_id: "b2", amount_minor: -45_217 })
  })

  it("parent share + subsidy = total exactly, across many generated cases", () => {
    let seed = 7
    const rnd = (n: number) => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed % n }
    const values = ["full", "half_am", "half_pm", "none"] as const
    for (let i = 0; i < 300; i++) {
      const days = { Monday: values[rnd(4)], Tuesday: values[rnd(4)], Wednesday: values[rnd(4)], Thursday: values[rnd(4)], Friday: values[rnd(4)] }
      const type = (["fixed_month", "per_day", "percentage"] as const)[rnd(3)]
      const d = draftFamilyInvoice(input({
        bookings: [booking({ days, valid_from: `2027-03-${String(1 + rnd(20)).padStart(2, "0")}` })],
        contracts: rnd(2) ? new Map([["b1", { booking_id: "b1", monthly_fee_minor: 50_000 + rnd(300_000), currency_id: CHF }]]) : new Map(),
        tariffs: [tariff({ price_minor: 3_000 + rnd(20_000), unit: (["day", "half_day", "percentage_month"] as const)[rnd(3)] })],
        subsidies: [subsidy({
          amount_type: type, amount_minor: type === "percentage" ? null : 1 + rnd(250_000), currency_id: type === "percentage" ? null : CHF,
          percent: type === "percentage" ? rnd(100_001) / 1000 : null, valid_from: `2027-03-${String(1 + rnd(28)).padStart(2, "0")}`,
        })],
        rules: { ...DEFAULT_BILLING_RULES, meals: { price_per_day_minor: rnd(2) * 1_050, on: ["full", "half_am"] } },
      }))
      expectExact(d)
      expect(Number.isInteger(d.total_minor)).toBe(true)
    }
  })
})

describe("careMismatches", () => {
  it("compares the confirmed % with the bookings overlapping the decision", () => {
    const s = { booking_id: null, valid_from: "2027-01-01", valid_until: "2027-06-30", confirmed_care_percentage: 50 }
    const bs = [
      { id: "old", valid_from: "2026-01-01", valid_until: "2026-12-31", care_percentage: 80 },
      { id: "now", valid_from: "2027-01-01", valid_until: null, care_percentage: 60 },
      { id: "ok", valid_from: "2027-02-01", valid_until: null, care_percentage: 50 },
    ]
    expect(careMismatches(s, bs)).toEqual([{ booking_id: "now", booking_percent: 60, confirmed_percent: 50 }])
    expect(careMismatches({ ...s, confirmed_care_percentage: null }, bs)).toEqual([])
    expect(careMismatches({ ...s, booking_id: "ok" }, bs)).toEqual([])
  })
})

describe("place confirmation", () => {
  const base = {
    kid: { name: "Mia Meier", date_of_birth: "2024-05-01" },
    cls: { id: "c1", name: "Sonnenblumen", location_id: null, schedule: null },
    contract: undefined, tariffs: [tariff()], plan: "Full-time", currency_id: CHF, currency_code: "CHF",
    units: DEFAULT_DAY_UNITS, meals: { price_per_day_minor: 1_050, on: ["full" as const] }, subsidies: [], today: "2026-07-01",
  }
  it("day tariff: average month = days per week × 52 / 12 × price", () => {
    const c = placeConfirmation({ ...base, booking: { ...booking({ days: { Monday: "full", Wednesday: "full", Friday: "half_am" }, care_percentage: 50 }), status: "planned" } })
    expect(c).toMatchObject({ days_per_week: 2.5, care_percentage: 50, monthly_fee_minor: 130_000, meals_per_week: 2, meals_per_month: 8.7 })
    expect(c.text).toContain("Start: 01/08/2026 · End: open")
    expect(c.text).toContain("Days: Mon full day, Wed full day, Fri morning (2.5 days per week)")
    expect(c.text).toContain("Monthly fee: CHF 1300.00")
  })
  it("contract fee wins; percentage tariff = price × care %", () => {
    const b = { ...booking({ care_percentage: 60 }), status: "active" }
    expect(placeConfirmation({ ...base, booking: b, contract: { booking_id: "b1", monthly_fee_minor: 199_950, currency_id: CHF } }).monthly_fee_minor).toBe(199_950)
    expect(placeConfirmation({ ...base, booking: b, tariffs: [tariff({ unit: "percentage_month", price_minor: 250_000 })] }).monthly_fee_minor).toBe(150_000)
  })
  it("lists the subsidy and warns when the confirmed % differs", () => {
    const c = placeConfirmation({ ...base, booking: { ...booking({ care_percentage: 60 }), status: "active" }, subsidies: [subsidy({ confirmed_care_percentage: 50 })] })
    expect(c.text).toContain("Subsidy: Gutscheine Bern, ref 2026-17, confirmed 50 % (approved)")
    expect(c.warnings).toContain("Mia Meier: booked 60 % but Gutscheine Bern (ref 2026-17) confirms 50 %")
  })
})
