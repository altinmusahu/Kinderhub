import { TenantSettingsService } from "../tenant_settings/tenant_settings.service"
import { StaffShiftsRepository, type WorkRecord } from "../staff_shifts/staff_shifts.repository"
import { workRecordOn } from "../staff_shifts/staff_shifts.service"
import { RatioRepository, type RatioClass } from "./ratio.repository"
import type { ClassRatioView, ReportRow, ReportSummaryRow, WeekHeat } from "./ratio.types"
import { classDay, hoursOn, locationDay, type DayShift, type DayStaffInfo, type RatioDay, type RatioMode } from "@/lib/ratio-day"
import { STATUS_ORDER, hhmm, worstStatus, type RatioRules, type RatioStatus } from "@/lib/ratio-engine"
import { addDays, localToUtc, localToday, mondayOf, toLocal } from "@/lib/zurich-time"

export class RatioNotFoundError extends Error {}

function infoFrom(records: WorkRecord[], date: string) {
  return (userId: string): DayStaffInfo => {
    const w = workRecordOn(records, userId, date)
    return { qualification: w?.qualification_level ?? null, counts_toward_ratio: w?.counts_toward_ratio ?? true }
  }
}

async function shiftsBetween(tenantId: string, from: string, to: string, scope: { locationId?: string; classIds?: string[] }): Promise<DayShift[]> {
  const rows = await StaffShiftsRepository.list(tenantId, {
    fromIso: localToUtc(from, "00:00").toISOString(),
    toIso: localToUtc(addDays(to, 1), "00:00").toISOString(),
    ...scope,
  })
  return rows.map((r) => ({ ...r, user_name: r.user_name }))
}

const compact = (d: RatioDay) => d.slots.map((s) => ({ from: s.from, status: s.status, reason: s.reason }))

export const RatioService = {
  async rules(tenantId: string): Promise<RatioRules> {
    return TenantSettingsService.get(tenantId, "ratio.rules") as Promise<RatioRules>
  },

  /** One class on one date. Live (default for today): check-ins so far, bookings for the rest of the day. */
  async classDay(tenantId: string, classId: string, opts: { date?: string; mode?: RatioMode; now?: Date } = {}): Promise<ClassRatioView | null> {
    const now = opts.now ?? new Date()
    const today = localToday(now)
    const date = opts.date ?? today
    const mode: RatioMode = opts.mode ?? (date === today ? "live" : date < today ? "actual" : "planned")
    const [cls] = await RatioRepository.classes(tenantId, { classId })
    if (!cls) throw new RatioNotFoundError("Class not found")
    const [rules, bookings, attendance, shifts, records] = await Promise.all([
      RatioService.rules(tenantId),
      RatioRepository.bookings(tenantId, [cls.id], date, date),
      mode === "planned" ? Promise.resolve([]) : RatioRepository.attendance(tenantId, [cls.id], date, date),
      shiftsBetween(tenantId, date, date, { classIds: [cls.id] }),
      StaffShiftsRepository.workRecords(tenantId),
    ])
    const nowMinutes = toLocal(now).minutes
    const info = infoFrom(records, date)
    const day = classDay({ cls, date, mode, rules, bookings, attendance, shifts, staffInfo: info, nowMinutes })
    if (!day) return null
    const current = date === today ? day.slots.find((s) => s.from <= nowMinutes && nowMinutes < s.to) ?? null : null
    const staff = shifts
      .filter((s) => toLocal(s.starts_at).date === date)
      .map((s) => {
        const i = info(s.user_id)
        return {
          user_id: s.user_id, name: s.user_name ?? "", qualification: i.qualification, counts_toward_ratio: i.counts_toward_ratio,
          start: hhmm(toLocal(s.starts_at).minutes), end: hhmm(toLocal(s.ends_at).minutes),
        }
      })
    return { ...day, class_id: cls.id, class_name: cls.name, current, staff }
  },

  /** Planned heat strip for a location's week: the location as a whole and each class. */
  async locationWeek(tenantId: string, locationId: string, week: string = localToday()): Promise<WeekHeat> {
    const monday = mondayOf(week)
    const sunday = addDays(monday, 6)
    const [rules, classes, records] = await Promise.all([
      RatioService.rules(tenantId),
      RatioRepository.classes(tenantId, { locationId }),
      StaffShiftsRepository.workRecords(tenantId),
    ])
    const ids = classes.map((c) => c.id)
    const [bookings, shifts] = await Promise.all([
      RatioRepository.bookings(tenantId, ids, monday, sunday),
      shiftsBetween(tenantId, monday, sunday, { locationId }),
    ])
    const days: WeekHeat["days"] = []
    for (let i = 0; i < 7; i++) {
      const date = addDays(monday, i)
      const info = infoFrom(records, date)
      const loc = locationDay({ locationId, classes, date, rules, bookings, shifts, staffInfo: info })
      const perClass = classes
        .map((cls) => ({ cls, d: classDay({ cls, date, mode: "planned", rules, bookings, attendance: [], shifts, staffInfo: info }) }))
        .filter((x): x is { cls: RatioClass; d: RatioDay } => x.d !== null)
        .map(({ cls, d }) => ({ class_id: cls.id, name: cls.name, status: d.summary.status, slots: compact(d) }))
      days.push({ date, location: loc ? { slots: compact(loc), status: loc.summary.status } : null, classes: perClass })
    }
    return { monday, days }
  },

  /**
   * Right now, every class that is open: live ratio of the current slot. For the Overview pill.
   */
  async now(tenantId: string, now: Date = new Date()): Promise<{ status: RatioStatus; open: number; classes: { id: string; name: string; status: RatioStatus; reason: string | null }[] }> {
    const date = localToday(now)
    const minutes = toLocal(now).minutes
    const [rules, classes, records] = await Promise.all([
      RatioService.rules(tenantId), RatioRepository.classes(tenantId), StaffShiftsRepository.workRecords(tenantId),
    ])
    const open = classes.filter((c) => {
      const h = hoursOn(c, date, rules)
      return h && h.opens <= minutes && minutes < h.closes
    })
    const ids = open.map((c) => c.id)
    const [bookings, attendance, shifts] = await Promise.all([
      RatioRepository.bookings(tenantId, ids, date, date),
      RatioRepository.attendance(tenantId, ids, date, date),
      shiftsBetween(tenantId, date, date, { classIds: ids }),
    ])
    const info = infoFrom(records, date)
    const out = open.map((cls) => {
      const d = classDay({ cls, date, mode: "live", rules, bookings, attendance, shifts, staffInfo: info, nowMinutes: minutes })
      const slot = d?.slots.find((s) => s.from <= minutes && minutes < s.to) ?? null
      return { id: cls.id, name: cls.name, status: slot?.status ?? "empty", reason: slot?.reason ?? null }
    })
    return { status: worstStatus(out.map((c) => c.status)), open: open.length, classes: out.sort((a, b) => STATUS_ORDER[b.status] - STATUS_ORDER[a.status]) }
  },

  /**
   * Monthly compliance: every class day of the month up to today. Days with check-ins use them
   * (what happened); days without use the bookings (what was planned), and say so.
   */
  async monthlyReport(tenantId: string, month: string, opts: { locationId?: string; now?: Date } = {}): Promise<{
    month: string; from: string; to: string; rows: ReportRow[]; summary: ReportSummaryRow[]; rules: RatioRules
  }> {
    const from = `${month}-01`
    const [y, m] = month.split("-").map(Number)
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
    const monthEnd = `${month}-${String(last).padStart(2, "0")}`
    const report = await RatioService.rangeReport(tenantId, from, monthEnd, opts)
    return { month, ...report, from }
  },

  /** Ratio per class and day over [from, to] (to capped at today): check-ins where taken, else bookings. */
  async rangeReport(tenantId: string, from: string, until: string, opts: { locationId?: string; now?: Date } = {}): Promise<{
    from: string; to: string; rows: ReportRow[]; summary: ReportSummaryRow[]; rules: RatioRules
  }> {
    const today = localToday(opts.now ?? new Date())
    const to = until < today ? until : today
    const [rules, classes, locations, records] = await Promise.all([
      RatioService.rules(tenantId),
      RatioRepository.classes(tenantId, { locationId: opts.locationId }),
      RatioRepository.locations(tenantId),
      StaffShiftsRepository.workRecords(tenantId),
    ])
    const locName = new Map(locations.map((l) => [l.id, l.name]))
    const ids = classes.map((c) => c.id)
    const rows: ReportRow[] = []
    if (from <= to && ids.length) {
      const [bookings, attendance, shifts] = await Promise.all([
        RatioRepository.bookings(tenantId, ids, from, to),
        RatioRepository.attendance(tenantId, ids, from, to),
        shiftsBetween(tenantId, from, to, { classIds: ids }),
      ])
      for (let date = from; date <= to; date = addDays(date, 1)) {
        const info = infoFrom(records, date)
        for (const cls of classes) {
          const checkedIn = attendance.some((a) => a.class_id === cls.id && a.date === date && a.check_in)
          const mode: RatioMode = checkedIn ? "actual" : "planned"
          const d = classDay({ cls, date, mode, rules, bookings, attendance, shifts, staffInfo: info })
          if (!d) continue
          const w = d.summary.worst
          rows.push({
            date, class_id: cls.id, class_name: cls.name, location_name: (cls.location_id && locName.get(cls.location_id)) || "",
            source: checkedIn ? "check-ins" : "bookings",
            open_minutes: d.summary.open_minutes, ok_minutes: d.summary.ok_minutes,
            tight_minutes: d.summary.tight_minutes, breach_minutes: d.summary.breach_minutes, status: d.summary.status,
            worst_time: w ? `${hhmm(w.from)}–${hhmm(w.to)}` : null,
            worst_children: w?.children ?? null, worst_required: w?.required ?? null, worst_staff: w?.staff ?? null, worst_reason: w?.reason ?? null,
          })
        }
      }
    }
    const summary: ReportSummaryRow[] = classes.map((cls) => {
      const mine = rows.filter((r) => r.class_id === cls.id)
      const open = mine.reduce((n, r) => n + r.open_minutes, 0)
      const breach = mine.reduce((n, r) => n + r.breach_minutes, 0)
      return {
        class_id: cls.id, class_name: cls.name, location_name: (cls.location_id && locName.get(cls.location_id)) || "",
        days_open: mine.length, days_with_breach: mine.filter((r) => r.breach_minutes > 0).length,
        open_minutes: open, tight_minutes: mine.reduce((n, r) => n + r.tight_minutes, 0), breach_minutes: breach,
        compliant_percent: open ? Math.round(((open - breach) / open) * 1000) / 10 : 100,
      }
    })
    return { from, to, rows, summary, rules }
  },
}
