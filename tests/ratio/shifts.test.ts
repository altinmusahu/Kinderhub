import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }))

import { StaffShiftsRepository, type ShiftRow } from "@/app/api/modules/staff_shifts/staff_shifts.repository"
import {
  StaffShiftsService, ShiftBlockedByLeaveError, ShiftConflictError, ShiftInvalidError, leaveCheck, workRecordOn,
} from "@/app/api/modules/staff_shifts/staff_shifts.service"
import { createShiftSchema } from "@/app/api/modules/staff_shifts/staff_shifts.validation"
import type { LeaveOverlap } from "@/app/api/modules/staff_shifts/staff_shifts.types"

const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const U = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const L = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
const C = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
const viewer = { tenantId: T, userId: U }
const base = { user_id: U, location_id: L, class_id: C, date: "2027-01-05", start: "07:30", end: "16:30", break_minutes: 30 }

const leave = (status: "approved" | "pending", leave_type = "annual"): LeaveOverlap =>
  ({ leave_id: "l1", leave_type, status, start_date: "2027-01-04", end_date: "2027-01-08" })

let saved: ShiftRow | null = null

beforeEach(() => {
  vi.restoreAllMocks()
  saved = null
  vi.spyOn(StaffShiftsRepository, "user").mockResolvedValue({ id: U, name: "Mia Keller", is_active: true })
  vi.spyOn(StaffShiftsRepository, "location").mockResolvedValue({ id: L, name: "Seefeld" })
  vi.spyOn(StaffShiftsRepository, "classInTenant").mockResolvedValue({ id: C, location_id: L, name: "Sonnen" })
  vi.spyOn(StaffShiftsRepository, "leaveOn").mockResolvedValue([])
  vi.spyOn(StaffShiftsRepository, "overlapping").mockResolvedValue([])
  vi.spyOn(StaffShiftsRepository, "insert").mockImplementation(async (row) => {
    saved = { ...row, id: "s1", created_at: "x", updated_at: "x", user_name: "Mia Keller", class_name: "Sonnen" } as ShiftRow
    return "s1"
  })
  vi.spyOn(StaffShiftsRepository, "findById").mockImplementation(async () => saved)
})

describe("shift times", () => {
  it("rejects a shift ending before it starts, or a break as long as the shift", () => {
    expect(createShiftSchema.safeParse({ ...base, start: "16:00", end: "08:00" }).success).toBe(false)
    expect(createShiftSchema.safeParse({ ...base, start: "08:00", end: "09:00", break_minutes: 60 }).success).toBe(false)
    expect(createShiftSchema.safeParse(base).success).toBe(true)
  })
})

describe("leave on the shift's day", () => {
  it("approved leave blocks, pending leave only warns", () => {
    expect(() => leaveCheck([leave("approved", "sick")], "Mia")).toThrow(ShiftBlockedByLeaveError)
    expect(() => leaveCheck([leave("approved", "sick")], "Mia")).toThrow(/approved sick leave/)
    expect(leaveCheck([leave("pending")], "Mia")).toEqual(["Mia has requested annual leave for that day (not decided yet)."])
    expect(leaveCheck([], "Mia")).toEqual([])
  })

  it("create: approved leave → blocked and nothing saved", async () => {
    vi.mocked(StaffShiftsRepository.leaveOn).mockResolvedValue([leave("approved")])
    await expect(StaffShiftsService.create(viewer, base)).rejects.toBeInstanceOf(ShiftBlockedByLeaveError)
    expect(StaffShiftsRepository.insert).not.toHaveBeenCalled()
  })

  it("create: pending leave → saved, with a warning", async () => {
    vi.mocked(StaffShiftsRepository.leaveOn).mockResolvedValue([leave("pending")])
    const r = await StaffShiftsService.create(viewer, base)
    expect(r.warnings).toHaveLength(1)
    expect(r.shift).toMatchObject({ date: "2027-01-05", start: "07:30", end: "16:30", break_minutes: 30 })
  })

  it("a cancelled shift is not checked against leave", async () => {
    vi.mocked(StaffShiftsRepository.leaveOn).mockResolvedValue([leave("approved")])
    const r = await StaffShiftsService.create(viewer, { ...base, status: "cancelled" })
    expect(r.shift.status).toBe("cancelled")
    expect(StaffShiftsRepository.leaveOn).not.toHaveBeenCalled()
  })
})

describe("shift references and overlaps", () => {
  it("stores Zurich local times as UTC (winter: +01:00)", async () => {
    await StaffShiftsService.create(viewer, base)
    expect(saved?.starts_at).toBe("2027-01-05T06:30:00.000Z")
    expect(saved?.ends_at).toBe("2027-01-05T15:30:00.000Z")
  })

  it("rejects a class at another location and an inactive staff member", async () => {
    vi.mocked(StaffShiftsRepository.classInTenant).mockResolvedValue({ id: C, location_id: "other", name: "Sonnen" })
    await expect(StaffShiftsService.create(viewer, base)).rejects.toThrow(/another location/)
    vi.mocked(StaffShiftsRepository.classInTenant).mockResolvedValue({ id: C, location_id: L, name: "Sonnen" })
    vi.mocked(StaffShiftsRepository.user).mockResolvedValue({ id: U, name: "Mia", is_active: false })
    await expect(StaffShiftsService.create(viewer, base)).rejects.toBeInstanceOf(ShiftInvalidError)
  })

  it("rejects a second shift that overlaps the first", async () => {
    vi.mocked(StaffShiftsRepository.overlapping).mockResolvedValue([{ starts_at: "2027-01-05T07:00:00Z", ends_at: "2027-01-05T11:00:00Z" } as never])
    await expect(StaffShiftsService.create(viewer, base)).rejects.toBeInstanceOf(ShiftConflictError)
  })
})

describe("workRecordOn", () => {
  const rec = (start: string, end: string | null, q: string) =>
    ({ user_id: U, start_date: start, end_date: end, position_name: null, qualification_level: q, counts_toward_ratio: true, employment_percentage: null }) as never
  it("uses the work_tracking row valid on the day, else the current one", () => {
    const records = [rec("2024-01-01", "2026-07-31", "in_training"), rec("2026-08-01", null, "qualified")]
    expect(workRecordOn(records, U, "2026-03-01")?.qualification_level).toBe("in_training")
    expect(workRecordOn(records, U, "2027-01-05")?.qualification_level).toBe("qualified")
    expect(workRecordOn(records, U, "2020-01-01")?.qualification_level).toBe("qualified")
  })
})
