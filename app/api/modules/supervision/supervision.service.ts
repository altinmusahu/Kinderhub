// Supervision report (Aufsichtsbericht) for one location and period: licensed vs booked places per
// weekday, the staff with qualification and check status, the ratio summary and incident counts.
// Counts and statuses only: no child names, no health details, no extract content (D6).

import { WEEKDAYS, peakOccupancy, type Weekday } from "@/lib/bookings"
import { locationCapacity } from "@/lib/licensed-places"
import { staffStatus, type ComplianceRules } from "@/lib/staff-compliance"
import { addDays, localToUtc, localToday } from "@/lib/zurich-time"
import { INCIDENT_SEVERITIES, INCIDENT_TYPES } from "../incidents/incidents.types"
import { RatioRepository } from "../ratio/ratio.repository"
import { RatioService } from "../ratio/ratio.service"
import { SensitiveAccessService } from "../sensitive_access/sensitive_access.service"
import { StaffComplianceRepository } from "../staff_compliance/staff_compliance.repository"
import { StaffShiftsRepository } from "../staff_shifts/staff_shifts.repository"
import { workRecordOn } from "../staff_shifts/staff_shifts.service"
import { TenantSettingsService } from "../tenant_settings/tenant_settings.service"
import { SupervisionRepository } from "./supervision.repository"
import {
  SupervisionNotFoundError, type SupervisionIncidents, type SupervisionReport, type SupervisionStaff, type SupervisionWeekday,
} from "./supervision.types"
import { supervisionQuerySchema } from "./supervision.validation"

type Viewer = { tenantId: string; userId: string }
/** What the viewer may see besides the roster part (roster:view is checked by the caller). */
export type SupervisionAccess = { staffChecks: boolean; incidents: boolean }

const WORKDAYS = WEEKDAYS.slice(0, 5)

export function weekdayRows(
  licensed: number | null,
  bookings: Parameters<typeof peakOccupancy>[0],
  from: string,
  until: string,
): SupervisionWeekday[] {
  return WEEKDAYS.flatMap((weekday: Weekday) => {
    const p = peakOccupancy(bookings, weekday, from, until)
    const booked = Math.max(p.am, p.pm)
    // Weekends only when someone is booked then.
    if (!WORKDAYS.includes(weekday) && booked === 0) return []
    return [{ weekday, licensed, booked, am: p.am, pm: p.pm, free: licensed === null ? null : licensed - booked }]
  })
}

export function incidentCounts(rows: { incident_type: (typeof INCIDENT_TYPES)[number]; severity: (typeof INCIDENT_SEVERITIES)[number] }[]): SupervisionIncidents {
  const by_severity = Object.fromEntries(INCIDENT_SEVERITIES.map((s) => [s, 0])) as SupervisionIncidents["by_severity"]
  const types = new Map<string, number>()
  for (const r of rows) {
    by_severity[r.severity] = (by_severity[r.severity] ?? 0) + 1
    types.set(r.incident_type, (types.get(r.incident_type) ?? 0) + 1)
  }
  return {
    total: rows.length,
    by_type: INCIDENT_TYPES.filter((t) => types.has(t)).map((type) => ({ type, count: types.get(type)! })),
    by_severity,
  }
}

export const SupervisionService = {
  async report(v: Viewer, raw: unknown, access: SupervisionAccess, now = new Date()): Promise<SupervisionReport> {
    const q = supervisionQuerySchema.parse(raw)
    const location = await SupervisionRepository.location(v.tenantId, q.location_id)
    if (!location) throw new SupervisionNotFoundError("Location not found")

    const classes = await RatioRepository.classes(v.tenantId, { locationId: location.id })
    const classIds = classes.map((c) => c.id)
    const range = { fromIso: localToUtc(q.from, "00:00").toISOString(), toIso: localToUtc(addDays(q.to, 1), "00:00").toISOString() }
    const [bookings, byLocation, byClass, leads, records, ratio, incidents] = await Promise.all([
      RatioRepository.bookings(v.tenantId, classIds, q.from, q.to),
      StaffShiftsRepository.list(v.tenantId, { ...range, locationId: location.id }),
      classIds.length ? StaffShiftsRepository.list(v.tenantId, { ...range, classIds }) : Promise.resolve([]),
      SupervisionRepository.classStaff(v.tenantId, location.id),
      StaffShiftsRepository.workRecords(v.tenantId),
      RatioService.rangeReport(v.tenantId, q.from, q.to, { locationId: location.id, now }),
      access.incidents ? SupervisionRepository.incidents(v.tenantId, classIds, q.from, q.to) : Promise.resolve(null),
    ])

    // Staff: anyone with a shift at the location (or in one of its groups) in the period, plus group leads/assistants.
    const ids = [...new Set([...byLocation, ...byClass].map((s) => s.user_id).concat(leads))]
    const users = (await SupervisionRepository.users(v.tenantId, ids)).filter((u) => u.is_active || byLocation.concat(byClass).some((s) => s.user_id === u.id))
    let checks: ((u: { id: string; role_id: string | null }) => SupervisionStaff["compliance"]) = () => null
    if (access.staffChecks && users.length) {
      const today = localToday(now)
      const [rules, items] = await Promise.all([
        TenantSettingsService.get(v.tenantId, "compliance.rules") as Promise<ComplianceRules>,
        StaffComplianceRepository.items(v.tenantId),
      ])
      const mine = items.filter((i) => ids.includes(i.user_id))
      checks = (u) => {
        const s = staffStatus(u, mine, rules, today)
        // Status per check type only: result, notes, dates and files stay out.
        return { status: s.status, checks: s.lines.filter((l) => l.required || l.item).map((l) => ({ type: l.type, status: l.status })) }
      }
      // D6: logged before anything is returned.
      await SensitiveAccessService.record({
        tenantId: v.tenantId, userId: v.userId, resource: "staff_checks", action: "export", context: "supervision_report",
        subjectType: "tenant", subjectId: v.tenantId, kidIds: [], userIds: users.map((u) => u.id),
      })
    }
    const staff: SupervisionStaff[] = users.map((u) => {
      const w = workRecordOn(records, u.id, q.to)
      return {
        user_id: u.id, name: u.name, position: w?.position_name ?? null, qualification: w?.qualification_level ?? null,
        pensum: w?.employment_percentage ?? null, compliance: checks(u),
      }
    }).sort((a, b) => a.name.localeCompare(b.name))

    const capacity = locationCapacity(location, classes)
    return {
      location,
      from: q.from,
      until: q.to,
      ratio_to: ratio.to,
      generated_at: now.toISOString(),
      capacity: { licensed_places: capacity.licensed_places, classes_capacity: capacity.classes_capacity, over: capacity.over },
      classes: classes.map((c) => ({ id: c.id, name: c.name, capacity: c.capacity })),
      weekdays: weekdayRows(location.licensed_places, bookings, q.from, q.to),
      staff,
      compliance_included: access.staffChecks,
      ratio: ratio.summary,
      incidents: incidents ? incidentCounts(incidents) : null,
    }
  },
}
