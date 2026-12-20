import { addDays, localToUtc, toLocal, mondayOf, localToday } from "@/lib/zurich-time"
import { StaffShiftsRepository, type ShiftRow, type WorkRecord } from "./staff_shifts.repository"
import type { LeaveOverlap, RosterStaff, ShiftSaveResult, ShiftView } from "./staff_shifts.types"
import { createShiftSchema, updateShiftSchema, type CreateShiftInput } from "./staff_shifts.validation"

export class ShiftNotFoundError extends Error {}
export class ShiftInvalidError extends Error {}
export class ShiftConflictError extends Error {}
/** Approved leave on the shift's day. 409 with the leave in `leave`. */
export class ShiftBlockedByLeaveError extends Error {
  constructor(message: string, readonly leave: LeaveOverlap) { super(message) }
}

type Viewer = { tenantId: string; userId: string }

const LEAVE_LABEL: Record<string, string> = {
  annual: "annual leave", sick: "sick leave", unpaid: "unpaid leave", maternity: "maternity leave",
  paternity: "paternity leave", bereavement: "bereavement leave", personal: "personal leave",
}

export function toView(r: ShiftRow): ShiftView {
  const s = toLocal(r.starts_at)
  const e = toLocal(r.ends_at)
  const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`
  return { ...r, date: s.date, start: hm(s.minutes), end: hm(e.minutes) }
}

/** The work_tracking row valid on `date` (else the current one, else the latest). */
export function workRecordOn(records: WorkRecord[], userId: string, date: string): WorkRecord | null {
  const mine = records.filter((r) => r.user_id === userId)
  return mine.find((r) => (!r.start_date || r.start_date <= date) && (r.end_date === null || r.end_date >= date))
    ?? mine.find((r) => r.end_date === null)
    ?? [...mine].sort((a, b) => (b.start_date ?? "").localeCompare(a.start_date ?? ""))[0]
    ?? null
}

/**
 * Leave on the shift's day: approved leave blocks, pending leave is a warning. Returns the
 * warnings; throws ShiftBlockedByLeaveError.
 */
export function leaveCheck(leave: LeaveOverlap[], who: string): string[] {
  const approved = leave.find((l) => l.status === "approved")
  if (approved) {
    throw new ShiftBlockedByLeaveError(`${who} is on approved ${LEAVE_LABEL[approved.leave_type] ?? "leave"} that day.`, approved)
  }
  return leave.filter((l) => l.status === "pending")
    .map((l) => `${who} has requested ${LEAVE_LABEL[l.leave_type] ?? "leave"} for that day (not decided yet).`)
}

async function validateRefs(tenantId: string, v: CreateShiftInput): Promise<{ who: string }> {
  const [user, location, cls] = await Promise.all([
    StaffShiftsRepository.user(tenantId, v.user_id),
    StaffShiftsRepository.location(tenantId, v.location_id),
    v.class_id ? StaffShiftsRepository.classInTenant(tenantId, v.class_id) : Promise.resolve(null),
  ])
  if (!user) throw new ShiftInvalidError("Staff member not found")
  if (!user.is_active) throw new ShiftInvalidError(`${user.name} is inactive`)
  if (!location) throw new ShiftInvalidError("Location not found")
  if (v.class_id) {
    if (!cls) throw new ShiftInvalidError("Class not found")
    if (cls.location_id && cls.location_id !== v.location_id) throw new ShiftInvalidError(`${cls.name} is at another location`)
  }
  return { who: user.name || "This staff member" }
}

async function checkAndSave(viewer: Viewer, v: CreateShiftInput, existingId: string | null): Promise<ShiftSaveResult> {
  const { who } = await validateRefs(viewer.tenantId, v)
  const startsAt = localToUtc(v.date, v.start).toISOString()
  const endsAt = localToUtc(v.date, v.end).toISOString()

  let warnings: string[] = []
  if (v.status !== "cancelled") {
    warnings = leaveCheck(await StaffShiftsRepository.leaveOn(viewer.tenantId, v.user_id, v.date), who)
    const clash = await StaffShiftsRepository.overlapping(viewer.tenantId, v.user_id, startsAt, endsAt, existingId)
    if (clash.length) {
      const c = toLocal(clash[0].starts_at)
      const e = toLocal(clash[0].ends_at)
      const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`
      throw new ShiftConflictError(`${who} already has a shift ${hm(c.minutes)}–${hm(e.minutes)} that day.`)
    }
  }

  const row = {
    tenant_id: viewer.tenantId, user_id: v.user_id, location_id: v.location_id, class_id: v.class_id,
    starts_at: startsAt, ends_at: endsAt, break_minutes: v.break_minutes, status: v.status, notes: v.notes,
  }
  let id = existingId
  if (id) await StaffShiftsRepository.update(viewer.tenantId, id, row)
  else id = await StaffShiftsRepository.insert({ ...row, created_by: viewer.userId })
  const saved = await StaffShiftsRepository.findById(viewer.tenantId, id)
  if (!saved) throw new Error("Saved shift not found")
  return { shift: toView(saved), warnings }
}

export const StaffShiftsService = {
  /** Shifts of one location for the week starting on the Monday of `week` (local time). */
  async listWeek(tenantId: string, locationId: string, week: string = localToday()): Promise<{ monday: string; shifts: ShiftView[] }> {
    const monday = mondayOf(week)
    const rows = await StaffShiftsRepository.list(tenantId, {
      fromIso: localToUtc(monday, "00:00").toISOString(),
      toIso: localToUtc(addDays(monday, 7), "00:00").toISOString(),
      locationId,
      includeCancelled: true,
    })
    return { monday, shifts: rows.map(toView) }
  },

  /** Active staff with the ratio fields valid on `date`. */
  async rosterStaff(tenantId: string, date: string = localToday()): Promise<RosterStaff[]> {
    const [users, records] = await Promise.all([StaffShiftsRepository.users(tenantId), StaffShiftsRepository.workRecords(tenantId)])
    return users.filter((u) => u.is_active).map((u) => {
      const w = workRecordOn(records, u.id, date)
      return {
        id: u.id, name: u.name, is_active: u.is_active, position_name: w?.position_name ?? null,
        qualification_level: w?.qualification_level ?? null, counts_toward_ratio: w?.counts_toward_ratio ?? true,
        employment_percentage: w?.employment_percentage ?? null,
      }
    })
  },

  async leaveForWeek(tenantId: string, monday: string) {
    return StaffShiftsRepository.leaveBetween(tenantId, monday, addDays(monday, 6))
  },

  async create(viewer: Viewer, raw: unknown): Promise<ShiftSaveResult> {
    return checkAndSave(viewer, createShiftSchema.parse(raw), null)
  },

  /** Edits a shift (incl. cancelling it). Leave and overlaps are re-checked unless cancelled. */
  async update(viewer: Viewer, id: string, raw: unknown): Promise<ShiftSaveResult & { before: ShiftView }> {
    const patch = updateShiftSchema.parse(raw)
    const existing = await StaffShiftsRepository.findById(viewer.tenantId, id)
    if (!existing) throw new ShiftNotFoundError("Shift not found")
    const before = toView(existing)
    const merged: CreateShiftInput = createShiftSchema.parse({
      user_id: patch.user_id ?? before.user_id,
      location_id: patch.location_id ?? before.location_id,
      class_id: patch.class_id !== undefined ? patch.class_id : before.class_id,
      date: patch.date ?? before.date,
      start: patch.start ?? before.start,
      end: patch.end ?? before.end,
      break_minutes: patch.break_minutes ?? before.break_minutes,
      status: patch.status ?? before.status,
      notes: patch.notes !== undefined ? patch.notes : before.notes,
    })
    return { ...(await checkAndSave(viewer, merged, id)), before }
  },

  async get(tenantId: string, id: string): Promise<ShiftView> {
    const r = await StaffShiftsRepository.findById(tenantId, id)
    if (!r) throw new ShiftNotFoundError("Shift not found")
    return toView(r)
  },

  async delete(tenantId: string, id: string): Promise<ShiftView> {
    const r = await StaffShiftsService.get(tenantId, id)
    await StaffShiftsRepository.delete(tenantId, id)
    return r
  },
}
