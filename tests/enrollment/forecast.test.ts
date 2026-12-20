import { describe, it, expect } from "vitest"
import { buildForecast, bookingsInCell, forecastMonths, pipelineInCell, type ForecastBooking, type ForecastPipelineEntry } from "@/lib/forecast"

const C = "class-1"
const b = (id: string, days: ForecastBooking["days"], from: string, until: string | null = null): ForecastBooking =>
  ({ booking_id: id, class_id: C, kid_id: `k-${id}`, kid_name: id, valid_from: from, valid_until: until, days })
const p = (id: string, over: Partial<ForecastPipelineEntry> = {}): ForecastPipelineEntry =>
  ({ id, kid_id: `k-${id}`, kid_name: id, class_id: C, stage: "offered", desired_start_date: null, desired_days: null, ...over })

describe("forecast months", () => {
  it("gives 12 calendar months, the first starting today", () => {
    const m = forecastMonths("2026-12-20")
    expect(m).toHaveLength(12)
    expect(m[0]).toMatchObject({ key: "2026-12", from: "2026-12-20", until: "2026-12-31", label: "Dec 26" })
    expect(m[2]).toMatchObject({ key: "2027-02", from: "2027-02-01", until: "2027-02-28" })
    expect(m[11].key).toBe("2027-11")
  })
})

describe("forecast grid", () => {
  const months = forecastMonths("2026-12-20", 3)
  const cls = { id: C, name: "Willow", capacity: 2, weekdays: ["Monday", "Tuesday"] as ("Monday" | "Tuesday")[] }
  const bookings = [
    b("a", { Monday: "full" }, "2026-01-01", "2026-12-31"),
    b("b", { Monday: "half_am", Tuesday: "full" }, "2026-06-01"),
    b("c", { Monday: "full" }, "2027-02-01"),
  ]
  const pipeline = [
    p("x", { desired_days: { Monday: "full" } }),
    p("y", { desired_start_date: "2027-02-15", desired_days: { Tuesday: "full" } }),
    p("z", { class_id: "other" }),
  ]
  const [row] = buildForecast([cls], bookings, pipeline, months)

  it("shows the peak booked places per weekday and month", () => {
    expect(row.cells.Monday?.["2026-12"]).toMatchObject({ places: 2, capacity: 2 })
    expect(row.cells.Monday?.["2027-01"]).toMatchObject({ places: 1 })
    expect(row.cells.Monday?.["2027-02"]).toMatchObject({ places: 2 })
    expect(row.cells.Tuesday?.["2027-01"]).toMatchObject({ places: 1 })
  })

  it("adds the pipeline layer by wanted day and start date", () => {
    expect(row.cells.Monday?.["2026-12"].pipeline).toBe(1)
    expect(row.cells.Tuesday?.["2027-01"].pipeline).toBe(0)
    expect(row.cells.Tuesday?.["2027-02"].pipeline).toBe(1)
  })

  it("lists the children behind each number", () => {
    expect(bookingsInCell(bookings, C, "Monday", months[1]).map((x) => x.booking_id)).toEqual(["b"])
    expect(bookingsInCell(bookings, C, "Monday", months[2]).map((x) => x.booking_id)).toEqual(["b", "c"])
    expect(pipelineInCell(pipeline, C, "Tuesday", months[2]).map((x) => x.id)).toEqual(["y"])
  })
})
