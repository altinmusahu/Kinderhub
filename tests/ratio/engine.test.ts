import { describe, it, expect } from "vitest"
import {
  DEFAULT_RATIO_RULES, ageInMonthsOn, bandFor, bandsFor, bookedInterval, computeDay, evaluateSlot, shiftIntervals, summarise,
  type ChildPresence, type RatioBand, type RatioRules, type StaffPresence,
} from "@/lib/ratio-engine"
import { classDay, locationDay, type DayBooking, type DayShift } from "@/lib/ratio-day"
import { localToUtc, toLocal } from "@/lib/zurich-time"
import { ratioRulesSchema } from "@/app/api/modules/ratio/ratio.validation"

// Simple rules for readable numbers: 1 adult per 4 babies, per 5 toddlers, per 8 big children.
const BANDS: RatioBand[] = [
  { label: "Babies", min_months: 0, max_months: 17, children_per_staff: 4, weight: 1 },
  { label: "Toddlers", min_months: 18, max_months: 35, children_per_staff: 5, weight: 1 },
  { label: "Big", min_months: 36, max_months: null, children_per_staff: 8, weight: 1 },
]
const RULES: RatioRules = { ...DEFAULT_RATIO_RULES, bands: BANDS, require_qualified: false, tight_threshold: 0.9 }

const h = (t: string) => { const [a, b] = t.split(":").map(Number); return a * 60 + b }
const child = (id: string, age: number | null, from = "07:00", to = "18:00"): ChildPresence => ({ kid_id: id, age_months: age, intervals: [{ from: h(from), to: h(to) }] })
const adult = (id: string, from = "07:00", to = "18:00", q: StaffPresence["qualification"] = "qualified", breakMin = 0): StaffPresence =>
  ({ user_id: id, qualification: q, counts_toward_ratio: true, intervals: shiftIntervals(h(from), h(to), breakMin) })
const slot = (t: string) => ({ from: h(t), to: h(t) + 30 })

describe("mixed ages", () => {
  it("adds each child's share of a staff member by age band", () => {
    // 2 babies (2 × 1/4) + 5 toddlers (5 × 1/5) + 4 big (4 × 1/8) = 0.5 + 1 + 0.5 = 2 staff
    const kids = [child("b1", 6), child("b2", 12), ...[1, 2, 3, 4, 5].map((i) => child(`t${i}`, 24)), ...[1, 2, 3, 4].map((i) => child(`k${i}`, 48))]
    const two = evaluateSlot(slot("09:00"), kids, [adult("a"), adult("b")], RULES, BANDS)
    expect(two).toMatchObject({ children: 11, required: 2, staff: 2, status: "tight" })
    const one = evaluateSlot(slot("09:00"), kids, [adult("a")], RULES, BANDS)
    expect(one).toMatchObject({ status: "breach", reason: "Needs 2 staff, 1 on the floor" })
    const three = evaluateSlot(slot("09:00"), kids, [adult("a"), adult("b"), adult("c")], RULES, BANDS)
    expect(three.status).toBe("ok")
  })

  it("the same group is fine with older children and breaches with younger ones", () => {
    const older = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => child(`k${i}`, 40))
    const younger = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => child(`k${i}`, 10))
    expect(evaluateSlot(slot("10:00"), older, [adult("a"), adult("b")], RULES, BANDS).status).toBe("ok") // 1 of 2
    expect(evaluateSlot(slot("10:00"), younger, [adult("a")], RULES, BANDS).status).toBe("breach") // 2 needed
  })

  it("uses the band of the age on that day, with month boundaries inclusive", () => {
    expect(ageInMonthsOn("2025-06-15", "2026-12-14")).toBe(17)
    expect(ageInMonthsOn("2025-06-15", "2026-12-15")).toBe(18)
    expect(bandFor(17, BANDS).label).toBe("Babies")
    expect(bandFor(18, BANDS).label).toBe("Toddlers")
    expect(bandFor(500, BANDS).label).toBe("Big")
  })

  it("counts a child of unknown age in the most demanding band", () => {
    expect(bandFor(null, BANDS).label).toBe("Babies")
  })

  it("applies weighting factors (a baby as 1.5 places, 1 adult per 5 places)", () => {
    const swiss: RatioBand[] = [
      { label: "Baby", min_months: 0, max_months: 17, children_per_staff: 5, weight: 1.5 },
      { label: "Child", min_months: 18, max_months: null, children_per_staff: 5, weight: 1 },
    ]
    const kids = [child("b1", 8), child("b2", 9), child("c1", 30), child("c2", 30), child("c3", 30)] // 3 + 3 = 6 places
    const s = evaluateSlot(slot("09:00"), kids, [adult("a")], RULES, swiss)
    expect(s).toMatchObject({ weighted: 6, required: 1.2, status: "breach" })
  })

  it("uses a location's own bands when it has an override", () => {
    const rules = { ...RULES, location_overrides: [{ location_id: "L2", bands: [{ ...BANDS[2], min_months: 0 }] }] }
    expect(bandsFor(rules, "L2")).toHaveLength(1)
    expect(bandsFor(rules, "L1")).toBe(BANDS)
  })
})

describe("half days", () => {
  const halfDay = { am_until: "13:00", pm_from: "12:00" }
  it("a morning child is there until am_until, an afternoon child from pm_from", () => {
    expect(bookedInterval("half_am", h("07:00"), h("18:00"), halfDay)).toEqual([{ from: h("07:00"), to: h("13:00") }])
    expect(bookedInterval("half_pm", h("07:00"), h("18:00"), halfDay)).toEqual([{ from: h("12:00"), to: h("18:00") }])
    expect(bookedInterval("full", h("07:30"), h("18:00"), halfDay)).toEqual([{ from: h("07:30"), to: h("18:00") }])
    expect(bookedInterval("none", h("07:00"), h("18:00"), halfDay)).toEqual([])
  })

  it("morning and afternoon groups overlap over lunch only", () => {
    const kids = [
      ...[1, 2, 3, 4, 5].map((i) => ({ kid_id: `am${i}`, age_months: 24, intervals: bookedInterval("half_am", h("07:00"), h("18:00"), halfDay) })),
      ...[1, 2, 3, 4, 5].map((i) => ({ kid_id: `pm${i}`, age_months: 24, intervals: bookedInterval("half_pm", h("07:00"), h("18:00"), halfDay) })),
    ]
    const slots = computeDay({ opens: h("07:00"), closes: h("18:00"), children: kids, staff: [adult("a")], rules: RULES, bands: BANDS })
    const at = (t: string) => slots.find((s) => s.from === h(t))!
    expect(at("09:00")).toMatchObject({ children: 5, status: "tight" })   // 1 of 1
    expect(at("12:00")).toMatchObject({ children: 10, status: "breach" }) // lunch overlap: 2 needed
    expect(at("12:30")).toMatchObject({ children: 10, status: "breach" })
    expect(at("13:00")).toMatchObject({ children: 5, status: "tight" })
    expect(summarise(slots)).toMatchObject({ status: "breach", breach_minutes: 60 })
  })

  it("from bookings: half days follow the tenant's half-day times", () => {
    const bookings: DayBooking[] = [
      { kid_id: "k1", class_id: "C", valid_from: "2026-01-01", valid_until: null, days: { Monday: "half_am" }, date_of_birth: "2024-01-01" },
      { kid_id: "k2", class_id: "C", valid_from: "2026-01-01", valid_until: null, days: { Monday: "half_pm" }, date_of_birth: "2024-01-01" },
      { kid_id: "k3", class_id: "C", valid_from: "2026-01-01", valid_until: null, days: { Tuesday: "full" }, date_of_birth: "2024-01-01" },
    ]
    const rules = { ...RULES, half_day: { am_until: "12:30", pm_from: "12:30" } }
    const cls = { id: "C", name: "Willow", location_id: "L", schedule: { Monday: { opens: "07:00", closes: "18:00" } } }
    const d = classDay({ cls, date: "2027-01-04", mode: "planned", rules, bookings, attendance: [], shifts: [], staffInfo: () => ({ qualification: null, counts_toward_ratio: true }) })!
    expect(d.slots.find((s) => s.from === h("12:00"))?.kid_ids).toEqual(["k1"])
    expect(d.slots.find((s) => s.from === h("12:30"))?.kid_ids).toEqual(["k2"])
    expect(d.slots.every((s) => !s.kid_ids.includes("k3"))).toBe(true) // booked Tuesdays only
  })
})

describe("breaks", () => {
  it("puts the break in the middle of the shift, on a slot boundary", () => {
    expect(shiftIntervals(h("07:00"), h("16:00"), 30)).toEqual([{ from: h("07:00"), to: h("11:30") }, { from: h("12:00"), to: h("16:00") }])
    expect(shiftIntervals(h("08:00"), h("17:00"), 60)).toEqual([{ from: h("08:00"), to: h("12:00") }, { from: h("13:00"), to: h("17:00") }])
    expect(shiftIntervals(h("07:00"), h("12:00"), 0)).toEqual([{ from: h("07:00"), to: h("12:00") }])
  })

  it("a staff member on break doesn't count, so the slot can breach", () => {
    const kids = [1, 2, 3, 4, 5, 6].map((i) => child(`t${i}`, 24)) // 1.2 needed
    const staff = [adult("a", "07:00", "16:00", "qualified", 30), adult("b", "07:00", "18:00")]
    const slots = computeDay({ opens: h("07:00"), closes: h("18:00"), children: kids, staff, rules: RULES, bands: BANDS })
    expect(slots.find((s) => s.from === h("11:00"))).toMatchObject({ staff: 2, status: "ok" })
    expect(slots.find((s) => s.from === h("11:30"))).toMatchObject({ staff: 1, status: "breach" })
    expect(slots.find((s) => s.from === h("12:00"))).toMatchObject({ staff: 2, status: "ok" })
    expect(slots.find((s) => s.from === h("16:00"))).toMatchObject({ staff: 1, status: "breach" }) // a's shift ended
  })

  it("someone who leaves mid-slot doesn't count for that slot; a child arriving mid-slot does", () => {
    const s = evaluateSlot(slot("16:00"), [child("t", 24, "16:15", "18:00")], [adult("a", "07:00", "16:15")], RULES, BANDS)
    expect(s).toMatchObject({ children: 1, staff: 0, status: "breach" })
  })

  it("from shifts: break_minutes and local times (Europe/Zurich)", () => {
    const shifts: DayShift[] = [{
      user_id: "u1", class_id: "C", location_id: "L", status: "planned", break_minutes: 60,
      starts_at: localToUtc("2027-01-04", "08:00").toISOString(), ends_at: localToUtc("2027-01-04", "17:00").toISOString(),
    }]
    expect(toLocal(shifts[0].starts_at)).toEqual({ date: "2027-01-04", minutes: h("08:00") })
    const bookings: DayBooking[] = [{ kid_id: "k1", class_id: "C", valid_from: "2026-01-01", valid_until: null, days: { Monday: "full" }, date_of_birth: "2024-01-01" }]
    const cls = { id: "C", name: "Willow", location_id: "L", schedule: { Monday: { opens: "08:00", closes: "17:00" } } }
    const d = classDay({ cls, date: "2027-01-04", mode: "planned", rules: RULES, bookings, attendance: [], shifts, staffInfo: () => ({ qualification: "qualified", counts_toward_ratio: true }) })!
    expect(d.slots.filter((s) => s.status === "breach").map((s) => s.from)).toEqual([h("12:00"), h("12:30")])
  })
})

describe("who counts", () => {
  const kids = [child("t1", 24)]
  it("staff who don't count toward the ratio are ignored; interns count half by default", () => {
    const kitchen = { ...adult("cook"), counts_toward_ratio: false }
    expect(evaluateSlot(slot("09:00"), kids, [kitchen], RULES, BANDS).status).toBe("breach")
    expect(evaluateSlot(slot("09:00"), kids, [adult("i", "07:00", "18:00", "intern")], RULES, BANDS).staff).toBe(0.5)
  })
  it("requires a qualified staff member when the rule is on", () => {
    const rules = { ...RULES, require_qualified: true }
    expect(evaluateSlot(slot("09:00"), kids, [adult("x", "07:00", "18:00", "assistant")], rules, BANDS))
      .toMatchObject({ status: "breach", reason: "No qualified staff member on the floor" })
    expect(evaluateSlot(slot("09:00"), kids, [adult("x", "07:00", "18:00", null)], rules, BANDS).status).toBe("breach")
    expect(evaluateSlot(slot("09:00"), kids, [adult("q")], rules, BANDS).status).toBe("ok")
  })
  it("an empty slot is empty, not a breach", () => {
    expect(evaluateSlot(slot("09:00"), [], [], RULES, BANDS).status).toBe("empty")
  })
})

describe("actual vs planned", () => {
  const cls = { id: "C", name: "Willow", location_id: "L", schedule: { Monday: { opens: "07:00", closes: "18:00" } } }
  const date = "2027-01-04"
  const bookings: DayBooking[] = [1, 2, 3, 4, 5, 6].map((i) => ({ kid_id: `k${i}`, class_id: "C", valid_from: "2026-01-01", valid_until: null, days: { Monday: "full" as const }, date_of_birth: "2025-06-01" }))
  const shifts: DayShift[] = [{ user_id: "u1", class_id: "C", location_id: "L", status: "confirmed", break_minutes: 0, starts_at: localToUtc(date, "07:00").toISOString(), ends_at: localToUtc(date, "18:00").toISOString() }]
  const attendance = [1, 2, 3].map((i) => ({
    kid_id: `k${i}`, class_id: "C", date, status: "out", date_of_birth: "2025-06-01",
    check_in: localToUtc(date, "08:10").toISOString(), check_out: i === 3 ? null : localToUtc(date, "15:00").toISOString(),
  }))
  const info = () => ({ qualification: "qualified" as const, counts_toward_ratio: true })

  it("planned counts the bookings, actual the check-ins (still checked in = until closing)", () => {
    const planned = classDay({ cls, date, mode: "planned", rules: RULES, bookings, attendance, shifts, staffInfo: info })!
    const actual = classDay({ cls, date, mode: "actual", rules: RULES, bookings, attendance, shifts, staffInfo: info })!
    expect(planned.slots.find((s) => s.from === h("09:00"))).toMatchObject({ children: 6, status: "breach" })
    expect(actual.slots.find((s) => s.from === h("07:30"))?.status).toBe("empty")
    expect(actual.slots.find((s) => s.from === h("08:00"))?.children).toBe(3)
    expect(actual.slots.find((s) => s.from === h("17:30"))?.children).toBe(1)
  })

  it("live uses check-ins up to now and bookings after", () => {
    const live = classDay({ cls, date, mode: "live", rules: RULES, bookings, attendance, shifts, staffInfo: info, nowMinutes: h("10:10") })!
    expect(live.slots.find((s) => s.from === h("10:00"))?.children).toBe(3)
    expect(live.slots.find((s) => s.from === h("10:30"))?.children).toBe(6)
  })

  it("a closed weekday has no slots", () => {
    expect(classDay({ cls, date: "2027-01-05", mode: "planned", rules: RULES, bookings, attendance, shifts, staffInfo: info })).toBeNull()
  })

  it("the location view counts floaters (shifts without a class)", () => {
    const floater: DayShift = { ...shifts[0], user_id: "u2", class_id: null }
    const loc = locationDay({ locationId: "L", classes: [cls], date, rules: RULES, bookings, shifts: [...shifts, floater], staffInfo: info })!
    expect(loc.slots.find((s) => s.from === h("09:00"))).toMatchObject({ staff: 2, status: "ok" })
    const only = classDay({ cls, date, mode: "planned", rules: RULES, bookings, attendance, shifts: [...shifts, floater], staffInfo: info })!
    expect(only.slots.find((s) => s.from === h("09:00"))?.staff).toBe(1)
  })
})

describe("ratio rules validation", () => {
  it("accepts the defaults", () => {
    expect(ratioRulesSchema.safeParse(DEFAULT_RATIO_RULES).success).toBe(true)
  })
  it("rejects gaps, overlaps and an upper limit on the last band", () => {
    const gap = { ...DEFAULT_RATIO_RULES, bands: [{ ...BANDS[0] }, { ...BANDS[1], min_months: 20 }, BANDS[2]] }
    const capped = { ...DEFAULT_RATIO_RULES, bands: [BANDS[0], BANDS[1], { ...BANDS[2], max_months: 72 }] }
    const late = { ...DEFAULT_RATIO_RULES, bands: [{ ...BANDS[0], min_months: 3 }, BANDS[1], BANDS[2]] }
    expect(ratioRulesSchema.safeParse(gap).success).toBe(false)
    expect(ratioRulesSchema.safeParse(capped).success).toBe(false)
    expect(ratioRulesSchema.safeParse(late).success).toBe(false)
    expect(ratioRulesSchema.safeParse({ ...DEFAULT_RATIO_RULES, bands: BANDS }).success).toBe(true)
  })
})

describe("Europe/Zurich times", () => {
  it("converts local times in winter and summer", () => {
    expect(localToUtc("2027-01-04", "07:00").toISOString()).toBe("2027-01-04T06:00:00.000Z")
    expect(localToUtc("2027-07-05", "07:00").toISOString()).toBe("2027-07-05T05:00:00.000Z")
    expect(toLocal("2027-07-05T05:00:00.000Z")).toEqual({ date: "2027-07-05", minutes: 7 * 60 })
  })
  it("handles the DST switch days", () => {
    expect(localToUtc("2027-03-28", "09:00").toISOString()).toBe("2027-03-28T07:00:00.000Z")
    expect(localToUtc("2027-10-31", "09:00").toISOString()).toBe("2027-10-31T08:00:00.000Z")
  })
})
