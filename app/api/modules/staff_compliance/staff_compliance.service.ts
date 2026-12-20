import { formatDate } from "@/components/ui/helper"
import { localToday, weekdayOf } from "@/lib/zurich-time"
import {
  CHECK_STATUS_ORDER, STAFF_CHECK_LABELS, addDays, countIssues, defaultExpiry, dueEvents, isCriminalRecordType,
  itemStatus, staffStatus, type ComplianceRules, type DueEvent, type StaffComplianceStatus,
} from "@/lib/staff-compliance"
import { TenantSettingsService } from "../tenant_settings/tenant_settings.service"
import { SensitiveAccessService } from "../sensitive_access/sensitive_access.service"
import type { SensitiveAction, SensitiveContext, SensitiveAccessEntry } from "../sensitive_access/sensitive_access.types"
import { NotificationsService } from "../notifications/notifications.service"
import { StaffComplianceRepository, type StaffMember } from "./staff_compliance.repository"
import type {
  ComplianceDailyResult, ComplianceFile, ComplianceItemView, ComplianceOverviewRow, NewHireRow, StaffComplianceItem, StaffComplianceView,
} from "./staff_compliance.types"
import { createItemSchema, updateItemSchema } from "./staff_compliance.validation"

export class StaffCheckNotFoundError extends Error {}
export class StaffCheckInvalidError extends Error {}

type Viewer = { tenantId: string; userId: string }

const MAX_FILE_BYTES = 20 * 1024 * 1024
const FILE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"])
export const CRIMINAL_RECORD_UPLOAD_MESSAGE =
  "Criminal-record extracts are not stored. Record only that you checked it, the date, the result and when it is next due."

/**
 * D6: every view / edit / export of staff checks is logged BEFORE anything is returned or written.
 * A failure to log propagates, so nothing is shown unlogged.
 */
async function logAccess(v: Viewer, action: SensitiveAction, context: SensitiveContext, subject: { type: "user" | "tenant"; id: string }, userIds: string[]) {
  await SensitiveAccessService.record({
    tenantId: v.tenantId, userId: v.userId, resource: "staff_checks", action, context,
    subjectType: subject.type, subjectId: subject.id, kidIds: [], userIds,
  })
}

const rulesOf = (tenantId: string): Promise<ComplianceRules> => TenantSettingsService.get(tenantId, "compliance.rules")

async function staffOr404(tenantId: string, userId: string): Promise<StaffMember> {
  const s = await StaffComplianceRepository.staffMember(tenantId, userId)
  if (!s) throw new StaffCheckNotFoundError("Staff member not found")
  return s
}

async function itemOr404(tenantId: string, id: string): Promise<StaffComplianceItem> {
  const it = await StaffComplianceRepository.item(tenantId, id)
  if (!it) throw new StaffCheckNotFoundError("Check not found")
  return it
}

function fileName(path: string): string {
  return path.split("/").pop()?.replace(/^\d+_/, "") ?? "file"
}

async function views(tenantId: string, items: StaffComplianceItem[], rules: ComplianceRules, today: string): Promise<ComplianceItemView[]> {
  const [files, names] = await Promise.all([
    StaffComplianceRepository.files.list(tenantId, items.filter((i) => !isCriminalRecordType(i.type)).map((i) => i.id)),
    StaffComplianceRepository.userNames(tenantId, [...new Set(items.map((i) => i.verified_by).filter((x): x is string => !!x))]),
  ])
  const urls = await StaffComplianceRepository.files.signedUrls(files.map((f) => f.file_url))
  const byItem = new Map<string, ComplianceFile[]>()
  files.forEach((f, i) => {
    const list = byItem.get(f.entity_id) ?? []
    list.push({ id: f.id, name: fileName(f.file_url), url: urls[i] ?? null, created_at: f.created_at })
    byItem.set(f.entity_id, list)
  })
  return items.map((it) => ({
    ...it,
    verified_by_name: it.verified_by ? names.get(it.verified_by) ?? null : null,
    status: itemStatus(it, today, rules),
    files: byItem.get(it.id) ?? [],
    can_attach: !isCriminalRecordType(it.type),
  }))
}

/** Date strings in the future are refused (an extract or certificate is issued before it's recorded). */
function assertNotFuture(issuedOn: string, today: string) {
  if (issuedOn > today) throw new StaffCheckInvalidError("The issue date can't be in the future")
}

export const StaffComplianceService = {
  rules: rulesOf,

  /** One staff member's checks (Compliance tab). */
  async forStaff(v: Viewer, staffId: string, now = new Date()): Promise<StaffComplianceView> {
    const staff = await staffOr404(v.tenantId, staffId)
    const today = localToday(now)
    const [rules, items] = await Promise.all([rulesOf(v.tenantId), StaffComplianceRepository.items(v.tenantId, staffId)])
    await logAccess(v, "view", "staff_profile", { type: "user", id: staffId }, [staffId])
    const itemViews = await views(v.tenantId, items, rules, today)
    const status = staffStatus(staff, itemViews, rules, today)
    return { user_id: staff.id, name: staff.name, role_name: staff.role_name, status: status.status, lines: status.lines, items: itemViews }
  },

  async create(v: Viewer, staffId: string, raw: unknown, now = new Date()): Promise<{ item: ComplianceItemView; staff: StaffMember }> {
    const staff = await staffOr404(v.tenantId, staffId)
    const input = createItemSchema.parse(raw)
    const today = localToday(now)
    assertNotFuture(input.issued_on, today)
    const rules = await rulesOf(v.tenantId)
    const criminal = isCriminalRecordType(input.type)
    const verified = criminal || input.verified === true
    await logAccess(v, "edit", "staff_profile", { type: "user", id: staffId }, [staffId])
    const row = await StaffComplianceRepository.insert({
      tenant_id: v.tenantId,
      user_id: staffId,
      type: input.type,
      title: criminal ? STAFF_CHECK_LABELS[input.type] : input.title ?? STAFF_CHECK_LABELS[input.type],
      issued_on: input.issued_on,
      expires_on: input.expires_on ?? defaultExpiry(rules, input.type, input.issued_on),
      verified_by: verified ? v.userId : null,
      verified_at: verified ? now.toISOString() : null,
      result: criminal ? input.result : null,
      notes: criminal ? null : input.notes,
    })
    const [item] = await views(v.tenantId, [row], rules, today)
    return { item, staff }
  },

  /**
   * Edits a check. Changing the dates of a verified certificate clears the verification unless
   * `verified: true` is sent again; a criminal-record check is re-recorded by whoever edits it.
   */
  async update(v: Viewer, id: string, raw: unknown, now = new Date()): Promise<{ item: ComplianceItemView; staff: StaffMember }> {
    const existing = await itemOr404(v.tenantId, id)
    const staff = await staffOr404(v.tenantId, existing.user_id)
    const patch = updateItemSchema.parse(raw)
    const rules = await rulesOf(v.tenantId)
    const today = localToday(now)
    const criminal = isCriminalRecordType(existing.type)

    const issuedOn = patch.issued_on ?? existing.issued_on
    let expiresOn = patch.expires_on !== undefined ? patch.expires_on : existing.expires_on
    // Expiry still at the default for the old issue date → follow the new issue date.
    if (patch.expires_on === undefined && patch.issued_on && existing.expires_on === defaultExpiry(rules, existing.type, existing.issued_on)) {
      expiresOn = defaultExpiry(rules, existing.type, issuedOn)
    }
    const merged = createItemSchema.parse({
      type: existing.type,
      title: patch.title !== undefined ? patch.title : existing.title,
      issued_on: issuedOn,
      expires_on: expiresOn,
      result: patch.result !== undefined ? patch.result : existing.result,
      notes: patch.notes !== undefined ? patch.notes : existing.notes,
      verified: patch.verified,
    })
    assertNotFuture(merged.issued_on, today)

    const datesChanged = merged.issued_on !== existing.issued_on || merged.expires_on !== existing.expires_on
    let verification: Pick<StaffComplianceItem, "verified_by" | "verified_at"> = { verified_by: existing.verified_by, verified_at: existing.verified_at }
    if (criminal || patch.verified === true) verification = { verified_by: v.userId, verified_at: now.toISOString() }
    else if (patch.verified === false || datesChanged) verification = { verified_by: null, verified_at: null }

    await logAccess(v, "edit", "staff_profile", { type: "user", id: existing.user_id }, [existing.user_id])
    const row = await StaffComplianceRepository.update(v.tenantId, id, {
      title: criminal ? STAFF_CHECK_LABELS[existing.type] : merged.title ?? STAFF_CHECK_LABELS[existing.type],
      issued_on: merged.issued_on,
      expires_on: merged.expires_on,
      result: criminal ? merged.result : null,
      notes: criminal ? null : merged.notes,
      ...verification,
    })
    const [item] = await views(v.tenantId, [row], rules, today)
    return { item, staff }
  },

  /** Deletes a check and its files (a renewal should be added as a new check instead). */
  async delete(v: Viewer, id: string): Promise<{ item: StaffComplianceItem; staff: StaffMember }> {
    const item = await itemOr404(v.tenantId, id)
    const staff = await staffOr404(v.tenantId, item.user_id)
    await logAccess(v, "edit", "staff_profile", { type: "user", id: item.user_id }, [item.user_id])
    const files = await StaffComplianceRepository.files.list(v.tenantId, [id])
    await StaffComplianceRepository.files.remove(v.tenantId, files.map((f) => f.id), files.map((f) => f.file_url))
    await StaffComplianceRepository.delete(v.tenantId, id)
    return { item, staff }
  },

  /** Attach a certificate (PDF / photo). Refused for criminal-record extracts. */
  async addFile(v: Viewer, id: string, file: File): Promise<{ file: ComplianceFile; item: StaffComplianceItem; staff: StaffMember }> {
    const item = await itemOr404(v.tenantId, id)
    if (isCriminalRecordType(item.type)) throw new StaffCheckInvalidError(CRIMINAL_RECORD_UPLOAD_MESSAGE)
    if (file.size === 0 || file.size > MAX_FILE_BYTES) throw new StaffCheckInvalidError("Files must be 20 MB or smaller")
    if (!FILE_TYPES.has(file.type)) throw new StaffCheckInvalidError("Attach a PDF or a photo (JPG, PNG, WebP, HEIC)")
    const staff = await staffOr404(v.tenantId, item.user_id)
    await logAccess(v, "edit", "staff_profile", { type: "user", id: item.user_id }, [item.user_id])
    const path = `staff-compliance/${v.tenantId}/${id}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`
    await StaffComplianceRepository.files.upload(path, file)
    let doc
    try {
      doc = await StaffComplianceRepository.files.insert(v.tenantId, id, path)
    } catch (e) {
      await StaffComplianceRepository.files.removeFile(path)
      throw e
    }
    const [url] = await StaffComplianceRepository.files.signedUrls([path])
    return { file: { id: doc.id, name: fileName(path), url: url ?? null, created_at: doc.created_at }, item, staff }
  },

  async removeFile(v: Viewer, id: string, documentId: string): Promise<{ item: StaffComplianceItem; staff: StaffMember }> {
    const item = await itemOr404(v.tenantId, id)
    const doc = await StaffComplianceRepository.files.find(v.tenantId, id, documentId)
    if (!doc) throw new StaffCheckNotFoundError("File not found")
    const staff = await staffOr404(v.tenantId, item.user_id)
    await logAccess(v, "edit", "staff_profile", { type: "user", id: item.user_id }, [item.user_id])
    await StaffComplianceRepository.files.remove(v.tenantId, [doc.id], [doc.file_url])
    return { item, staff }
  },

  /** Team overview: every line that is missing, expiring, expired or not verified. */
  async overview(v: Viewer, now = new Date()): Promise<{ today: string; rules: ComplianceRules; staff_count: number; rows: ComplianceOverviewRow[] }> {
    const today = localToday(now)
    const [rules, staff, items] = await Promise.all([rulesOf(v.tenantId), StaffComplianceRepository.activeStaff(v.tenantId), StaffComplianceRepository.items(v.tenantId)])
    const rows: ComplianceOverviewRow[] = []
    for (const s of staff) {
      for (const l of staffStatus(s, items, rules, today).lines) {
        if (l.status === "ok") continue
        rows.push({ user_id: s.id, name: s.name, role_name: s.role_name, type: l.type, required: l.required, status: l.status, due: l.due, item_id: l.item?.id ?? null })
      }
    }
    rows.sort((a, b) => CHECK_STATUS_ORDER[b.status] - CHECK_STATUS_ORDER[a.status] || (a.due ?? "").localeCompare(b.due ?? "") || a.name.localeCompare(b.name))
    await logAccess(v, "view", "staff_compliance", { type: "tenant", id: v.tenantId }, rows.map((r) => r.user_id))
    return { today, rules, staff_count: staff.length, rows }
  },

  /** Staff whose first work_tracking start date is within the window (and future starters), with their checks. */
  async newHires(v: Viewer, opts: { days?: number; exporting?: boolean } = {}, now = new Date()): Promise<{ today: string; from: string; days: number; rows: NewHireRow[] }> {
    const today = localToday(now)
    const [rules, staff, items, employment] = await Promise.all([
      rulesOf(v.tenantId), StaffComplianceRepository.activeStaff(v.tenantId), StaffComplianceRepository.items(v.tenantId), StaffComplianceRepository.employment(v.tenantId),
    ])
    const days = opts.days ?? rules.new_hire_days
    const from = addDays(today, -days)
    const rows: NewHireRow[] = []
    for (const s of staff) {
      const emp = employment.get(s.id)
      if (!emp || emp.first_start < from) continue
      const st = staffStatus(s, items, rules, today)
      rows.push({
        user_id: s.id, name: s.name, role_name: s.role_name, position_name: emp.position_name, start_date: emp.first_start, status: st.status,
        checks: st.lines.filter((l) => l.required).map((l) => ({ type: l.type, status: l.status, due: l.due })),
      })
    }
    rows.sort((a, b) => b.start_date.localeCompare(a.start_date) || a.name.localeCompare(b.name))
    await logAccess(v, opts.exporting ? "export" : "view", opts.exporting ? "new_hire_export" : "new_hire_report", { type: "tenant", id: v.tenantId }, rows.map((r) => r.user_id))
    return { today, from, days, rows }
  },

  /** Who looked at / changed this person's checks (staff_checks full). */
  async accessLog(v: Viewer, staffId: string): Promise<SensitiveAccessEntry[]> {
    await staffOr404(v.tenantId, staffId)
    return SensitiveAccessService.listForStaff(v.tenantId, staffId)
  },

  /**
   * Daily job (cron), every tenant. Tells each staff member once per milestone (missing / expiring
   * / expired), and sends the managers' digest (counts only) on days with a new milestone, and on
   * Mondays while anything is open. Idempotent: notifications.dedupe_key. A system job, not a
   * person viewing the data, so no access-log row; texts carry no results and no notes.
   */
  async runDaily(now = new Date()): Promise<ComplianceDailyResult> {
    const today = localToday(now)
    const result: ComplianceDailyResult = { tenants: 0, staff_notified: 0, digests: 0 }
    for (const tenantId of await StaffComplianceRepository.tenantIds()) {
      try {
        const r = await runTenant(tenantId, today)
        result.tenants++
        result.staff_notified += r.staff_notified
        result.digests += r.digests
      } catch (e) {
        console.error(`[compliance] tenant ${tenantId}`, e)
      }
    }
    return result
  },
}

export function personalNotice(e: DueEvent): { title: string; body: string } {
  const label = STAFF_CHECK_LABELS[e.type].toLowerCase()
  if (e.kind === "missing") return { title: `Please hand in your ${label}`, body: "It is required for your role. Please give it to the Kita management." }
  if (e.kind === "expiring") return { title: `Your ${label} expires on ${formatDate(e.due!)}`, body: "Please renew it in time and hand in the new one." }
  return { title: `Your ${label} has expired`, body: `It expired on ${formatDate(e.due!)}. Please renew it and hand in the new one.` }
}

export function digestNotice(statuses: StaffComplianceStatus[], rules: ComplianceRules): { title: string; body: string; total: number } {
  const c = countIssues(statuses)
  const total = c.expired + c.missing + c.expiring + c.unverified
  return {
    title: `Staff checks: ${total} need${total === 1 ? "s" : ""} attention`,
    body: `Expired: ${c.expired} · Missing: ${c.missing} · Expiring within ${rules.expiring_within_days} days: ${c.expiring} · Not verified: ${c.unverified}. Open Staff → Compliance for details.`,
    total,
  }
}

async function runTenant(tenantId: string, today: string): Promise<{ staff_notified: number; digests: number }> {
  const [rules, staff, items] = await Promise.all([rulesOf(tenantId), StaffComplianceRepository.activeStaff(tenantId), StaffComplianceRepository.items(tenantId)])
  const statuses = staff.map((s) => staffStatus(s, items, rules, today))
  let created = 0
  for (const st of statuses) {
    for (const e of dueEvents(st)) {
      const n = personalNotice(e)
      const done = await NotificationsService.createOnce(
        { tenantId, recipient: { userId: e.user_id }, type: "compliance_due", title: n.title, body: n.body, email: true },
        e.key,
      )
      if (done) created++
    }
  }
  const digest = digestNotice(statuses, rules)
  let digests = 0
  if (created > 0 || (weekdayOf(today) === "Monday" && digest.total > 0)) {
    for (const roleId of await StaffComplianceRepository.digestRoles(tenantId)) {
      const done = await NotificationsService.createOnce(
        { tenantId, recipient: { roleId }, type: "compliance_digest", title: digest.title, body: digest.body, email: true },
        `compliance_digest:${today}:${roleId}`,
      )
      if (done) digests++
    }
  }
  return { staff_notified: created, digests }
}
