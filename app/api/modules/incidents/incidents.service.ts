import { formatDate } from "@/components/ui/helper"
import { sendEmail } from "@/lib/email"
import type { HealthAccess } from "@/lib/permissions/kid-access"
import { SensitiveAccessService } from "../sensitive_access/sensitive_access.service"
import type { SensitiveContext } from "../sensitive_access/sensitive_access.types"
import { NotificationsService } from "../notifications/notifications.service"
import { ParentActionTokensService } from "../parent_action_tokens/parent_action_tokens.service"
import { IncidentsRepository, type IncidentRow } from "./incidents.repository"
import {
  HEALTH_DETAIL_FIELDS, isHealthIncidentType, needsEscalation,
  type Incident, type IncidentActions, type IncidentAttachment, type IncidentParentView, type IncidentStatus, type IncidentView,
} from "./incidents.types"
import {
  FOLLOW_UP_FIELDS, acknowledgeSchema, createIncidentSchema, transitionSchema, updateIncidentSchema,
  type CreateIncidentInput, type UpdateIncidentInput,
} from "./incidents.validation"

export class IncidentNotFoundError extends Error { constructor(m = "Incident not found") { super(m) } }
export class IncidentForbiddenError extends Error { constructor(m = "You don't have permission to do this") { super(m) } }
export class IncidentConflictError extends Error {}
export class IncidentInvalidError extends Error {}

/** Parent links for incident acknowledgement are valid for 14 days. */
export const INCIDENT_ACK_TTL_HOURS = 14 * 24

/**
 * The workflow, enforced here (never in the UI):
 *   draft → submitted → reviewed (lead/admin) → [parent notified] → acknowledged (parent, via
 *   /p/<token>) → closed (lead/admin).
 * "Parent notified" is not a status: it sets notified_at / notified_method on a reviewed incident
 * and issues the acknowledgement link (repeatable, e.g. to resend a link).
 */
export const INCIDENT_TRANSITIONS = {
  submit: { from: ["draft"], to: "submitted" },
  review: { from: ["submitted"], to: "reviewed" },
  notify: { from: ["reviewed"], to: "reviewed" },
  acknowledge: { from: ["reviewed"], to: "acknowledged" },
  close: { from: ["acknowledged"], to: "closed" },
} as const satisfies Record<string, { from: readonly IncidentStatus[]; to: IncidentStatus }>
export type IncidentTransition = keyof typeof INCIDENT_TRANSITIONS

export function canTransition(status: IncidentStatus, action: IncidentTransition): boolean {
  return (INCIDENT_TRANSITIONS[action].from as readonly IncidentStatus[]).includes(status)
}

const DONE = { submit: "submitted", review: "reviewed", notify: "sent to a parent", close: "closed" } as const

const EDITABLE: readonly IncidentStatus[] = ["draft", "submitted"]
const DELETABLE: readonly IncidentStatus[] = ["draft", "submitted"]
const OPEN: readonly IncidentStatus[] = ["draft", "submitted", "reviewed", "acknowledged"]

export type Viewer = { tenantId: string; userId: string }

/** What the caller may do with incidents of one class. Resolved by the route (lib/permissions). */
export type IncidentPerms = {
  canView: boolean
  canEdit: boolean     // incidents edit (report, edit open reports, notify parents)
  canReview: boolean   // lead teacher of the class, or incidents full
  canDelete: boolean   // incidents full
  health: HealthAccess // incident_health for this class / child
}
export type PermsFor = (classId: string | null) => Promise<IncidentPerms>

export function actionsFor(i: Pick<Incident, "status" | "incident_type">, p: IncidentPerms): IncidentActions {
  const healthOk = !isHealthIncidentType(i.incident_type) || p.health.edit
  return {
    edit: p.canEdit && healthOk && EDITABLE.includes(i.status),
    submit: p.canEdit && healthOk && canTransition(i.status, "submit"),
    review: p.canReview && canTransition(i.status, "review"),
    notify: (p.canEdit || p.canReview) && canTransition(i.status, "notify"),
    close: p.canReview && canTransition(i.status, "close"),
    delete: p.canDelete && DELETABLE.includes(i.status),
    attach: p.canEdit && healthOk && OPEN.includes(i.status),
  }
}

function toView(row: IncidentRow, names: { users: Map<string, string>; parents: Map<string, string> }, p: IncidentPerms): IncidentView {
  const isHealth = isHealthIncidentType(row.incident_type)
  const hidden = isHealth && !p.health.view
  const view: IncidentView = {
    ...row,
    reported_by_name: names.users.get(row.reported_by) ?? null,
    reviewed_by_name: row.reviewed_by ? names.users.get(row.reviewed_by) ?? null : null,
    parent_ack_by_name: row.parent_ack_by_parent_id ? names.parents.get(row.parent_ack_by_parent_id) ?? null : null,
    is_health: isHealth,
    details_hidden: hidden,
    actions: actionsFor(row, p),
  }
  if (hidden) for (const f of HEALTH_DETAIL_FIELDS) view[f] = null
  return view
}

async function namesFor(tenantId: string, rows: IncidentRow[]) {
  const [users, parents] = await Promise.all([
    IncidentsRepository.userNames(tenantId, rows.flatMap((r) => [r.reported_by, r.reviewed_by ?? ""])),
    IncidentsRepository.parentNames(tenantId, rows.map((r) => r.parent_ack_by_parent_id ?? "")),
  ])
  return { users, parents }
}

/** Logs (before anything is returned) every health-type incident whose details are being shown. */
async function logHealthAccess(
  v: Viewer, views: IncidentView[], action: "view" | "edit" | "export", context: SensitiveContext,
  subject: { type: "class" | "kid" | "incident"; id: string },
) {
  const shown = views.filter((x) => x.is_health && !x.details_hidden)
  if (shown.length === 0) return
  await SensitiveAccessService.record({
    tenantId: v.tenantId, userId: v.userId, resource: "incident_health", action, context,
    subjectType: subject.type, subjectId: subject.id, kidIds: shown.map((x) => x.kid_id),
  })
}

async function loadInClass(v: Viewer, classId: string, id: string): Promise<IncidentRow> {
  const row = await IncidentsRepository.findById(v.tenantId, id)
  if (!row || row.class_id !== classId) throw new IncidentNotFoundError()
  return row
}

function requireHealthEdit(type: string, p: IncidentPerms) {
  if (isHealthIncidentType(type) && !p.health.edit) {
    throw new IncidentForbiddenError("Recording health details of an incident needs the Incident health details permission")
  }
}

async function single(v: Viewer, row: IncidentRow, p: IncidentPerms): Promise<IncidentView> {
  return toView(row, await namesFor(v.tenantId, [row]), p)
}

/** Owner/Admin get an in-app notification. Names the child only, never health details. */
async function escalate(v: Viewer, row: IncidentRow): Promise<void> {
  if (!needsEscalation(row)) return
  try {
    const roleIds = await IncidentsRepository.escalationRoleIds(v.tenantId)
    await Promise.all(roleIds.map((roleId) => NotificationsService.create({
      tenantId: v.tenantId, recipient: { roleId }, type: "incident_review",
      title: `Incident to review: ${row.kid_name ?? "a child"}`,
      body: `Occurred ${formatDate(row.occurred_at)}. Open the report to review it.`,
      entityType: "incident", entityId: row.id,
    })))
  } catch {
    // Best effort: the incident is saved either way; reviewers also see it in the class tab.
  }
}

export const IncidentsService = {
  /** Incidents of a class (newest first), health details redacted or logged. */
  async listForClass(v: Viewer, classId: string, p: IncidentPerms): Promise<IncidentView[]> {
    if (!p.canView) throw new IncidentForbiddenError()
    const rows = await IncidentsRepository.findByClass(v.tenantId, classId)
    const names = await namesFor(v.tenantId, rows)
    const views = rows.map((r) => toView(r, names, p))
    await logHealthAccess(v, views, "view", "class_incidents", { type: "class", id: classId })
    return views
  },

  /** A child's incidents across classes; each one only if the caller may see that class's incidents. */
  async listForKid(v: Viewer, kidId: string, permsFor: PermsFor): Promise<IncidentView[]> {
    const rows = await IncidentsRepository.findByKid(v.tenantId, kidId)
    const cache = new Map<string, Promise<IncidentPerms>>()
    const perms = (c: string | null) => { const k = c ?? ""; if (!cache.has(k)) cache.set(k, permsFor(c)); return cache.get(k)! }
    const visible: { row: IncidentRow; p: IncidentPerms }[] = []
    for (const row of rows) {
      const p = await perms(row.class_id)
      if (p.canView) visible.push({ row, p })
    }
    const names = await namesFor(v.tenantId, visible.map((x) => x.row))
    const views = visible.map(({ row, p }) => toView(row, names, p))
    await logHealthAccess(v, views, "view", "kid_incidents", { type: "kid", id: kidId })
    return views
  },

  /** One incident for the printable report. Opening it counts as an export of health details. */
  async getReport(v: Viewer, id: string, permsFor: PermsFor): Promise<{ incident: IncidentView; attachments: IncidentAttachment[] }> {
    const row = await IncidentsRepository.findById(v.tenantId, id)
    if (!row) throw new IncidentNotFoundError()
    const p = await permsFor(row.class_id)
    if (!p.canView) throw new IncidentForbiddenError()
    const incident = await single(v, row, p)
    await logHealthAccess(v, [incident], "export", "incident_report", { type: "incident", id })
    const attachments = incident.details_hidden ? [] : await this.attachmentsOf(v, row)
    return { incident, attachments }
  },

  async create(v: Viewer, classId: string, input: CreateIncidentInput, p: IncidentPerms): Promise<IncidentView> {
    if (!p.canEdit) throw new IncidentForbiddenError()
    const d = createIncidentSchema.parse(input)
    requireHealthEdit(d.incident_type, p)
    const kid = await IncidentsRepository.kid(v.tenantId, d.kid_id)
    if (!kid || kid.class_id !== classId) throw new IncidentInvalidError("This child isn't in this class")
    const { submit, ...fields } = d
    const row = await IncidentsRepository.insert({
      ...fields, tenant_id: v.tenantId, kid_id: kid.id, class_id: classId, reported_by: v.userId,
      status: submit ? "submitted" : "draft",
    })
    const view = await single(v, row, p)
    await logHealthAccess(v, [view], "edit", "class_incidents", { type: "incident", id: row.id })
    if (row.status === "submitted") await escalate(v, row)
    return view
  },

  /** Report fields while draft/submitted; follow-up fields until closed. */
  async update(v: Viewer, classId: string, id: string, input: UpdateIncidentInput, p: IncidentPerms): Promise<IncidentView> {
    if (!p.canEdit) throw new IncidentForbiddenError()
    const patch = updateIncidentSchema.parse(input)
    const keys = Object.keys(patch)
    if (keys.length === 0) throw new IncidentInvalidError("Nothing to change")
    const current = await loadInClass(v, classId, id)
    requireHealthEdit(current.incident_type, p)
    if (patch.incident_type) requireHealthEdit(patch.incident_type, p)
    const followUpOnly = keys.every((k) => (FOLLOW_UP_FIELDS as readonly string[]).includes(k))
    const allowed = followUpOnly ? OPEN : EDITABLE
    if (!allowed.includes(current.status)) {
      throw new IncidentConflictError(followUpOnly ? "This incident is closed." : "A reviewed incident can't be changed. Add follow-up notes instead.")
    }
    const row = await IncidentsRepository.updateIfStatus(v.tenantId, id, allowed, patch)
    if (!row) throw new IncidentConflictError("This incident was changed meanwhile. Reload and try again.")
    const view = await single(v, row, p)
    await logHealthAccess(v, [view], "edit", "class_incidents", { type: "incident", id })
    return view
  },

  async transition(
    v: Viewer, classId: string, id: string, input: unknown, p: IncidentPerms, opts: { origin: string },
  ): Promise<{ incident: IncidentView; link?: { url: string; expiresAt: string; emailed: boolean } }> {
    const t = transitionSchema.parse(input)
    const current = await loadInClass(v, classId, id)
    const allowedBy = actionsFor(current, p)
    if (!allowedBy[t.action]) {
      if (!canTransition(current.status, t.action)) {
        throw new IncidentConflictError(`An incident that is ${current.status} can't be ${DONE[t.action]}.`)
      }
      throw new IncidentForbiddenError()
    }
    const { from, to } = INCIDENT_TRANSITIONS[t.action]
    const now = new Date().toISOString()

    if (t.action === "notify") {
      const kid = await IncidentsRepository.kid(v.tenantId, current.kid_id)
      const parent = await IncidentsRepository.guardian(v.tenantId, t.parent_id, kid?.family_id ?? null)
      if (!parent) throw new IncidentInvalidError("Pick a guardian of this child")
      if (t.method === "email" && !parent.email) throw new IncidentInvalidError("This guardian has no email address")
      const row = await IncidentsRepository.updateIfStatus(v.tenantId, id, from, {
        notified_at: current.notified_at ?? now, notified_method: t.method, parent_notified: true,
      })
      if (!row) throw new IncidentConflictError("This incident was changed meanwhile. Reload and try again.")
      const issued = await ParentActionTokensService.issue({
        tenantId: v.tenantId, parentId: parent.id, purpose: "incident_ack",
        entityType: "incident", entityId: id, ttlHours: INCIDENT_ACK_TTL_HOURS,
      })
      const url = `${opts.origin}${issued.path}`
      let emailed = false
      if (t.method === "email" && parent.email) {
        const kita = await IncidentsRepository.tenantName(v.tenantId)
        const res = await sendEmail({
          tenantId: v.tenantId, to: parent.email,
          subject: `Incident report for ${kid?.firstname ?? "your child"}`,
          text: `Hello ${parent.firstname},\n\n${kita ?? "Your Kita"} has written an incident report for ${kid?.firstname ?? "your child"}. Please read it and confirm here (valid until ${formatDate(issued.expiresAt)}):\n\n${url}\n`,
        })
        emailed = res.sent
      }
      return { incident: await single(v, row, p), link: { url, expiresAt: issued.expiresAt, emailed } }
    }

    const patch: Partial<Incident> = { status: to }
    if (t.action === "review") Object.assign(patch, { reviewed_by: v.userId, reviewed_at: now })
    const row = await IncidentsRepository.updateIfStatus(v.tenantId, id, from, patch)
    if (!row) throw new IncidentConflictError("This incident was changed meanwhile. Reload and try again.")
    if (t.action === "submit") await escalate(v, row)
    return { incident: await single(v, row, p) }
  },

  async remove(v: Viewer, classId: string, id: string, p: IncidentPerms): Promise<IncidentRow> {
    if (!p.canDelete) throw new IncidentForbiddenError()
    const current = await loadInClass(v, classId, id)
    if (!DELETABLE.includes(current.status)) throw new IncidentConflictError("Reviewed incidents are kept as a record and can't be deleted.")
    const files = await IncidentsRepository.attachments.list(v.tenantId, id)
    if (!(await IncidentsRepository.deleteIfStatus(v.tenantId, id, DELETABLE))) throw new IncidentConflictError("This incident was changed meanwhile.")
    for (const f of files) await IncidentsRepository.attachments.remove(v.tenantId, f.id, f.file_url)
    return current
  },

  // ── Attachments (documents with entity_type 'incident') ─────────────────────────────────────

  async attachmentsOf(v: Viewer, row: IncidentRow): Promise<IncidentAttachment[]> {
    const files = await IncidentsRepository.attachments.list(v.tenantId, row.id)
    const urls = await IncidentsRepository.attachments.signedUrls(files.map((f) => f.file_url))
    return files.map((f, i) => ({ id: f.id, name: f.file_url.split("/").pop()?.replace(/^\d+_/, "") ?? "file", url: urls[i] ?? null, created_at: f.created_at }))
  },

  async listAttachments(v: Viewer, classId: string, id: string, p: IncidentPerms): Promise<IncidentAttachment[]> {
    if (!p.canView) throw new IncidentForbiddenError()
    const row = await loadInClass(v, classId, id)
    const view = toView(row, { users: new Map(), parents: new Map() }, p)
    if (view.details_hidden) throw new IncidentForbiddenError("Attachments of this incident need the Incident health details permission")
    await logHealthAccess(v, [view], "view", "incident_report", { type: "incident", id })
    return this.attachmentsOf(v, row)
  },

  async addAttachment(v: Viewer, classId: string, id: string, file: File, p: IncidentPerms): Promise<IncidentAttachment> {
    const row = await loadInClass(v, classId, id)
    if (!actionsFor(row, p).attach) throw new IncidentForbiddenError()
    if (file.size === 0 || file.size > MAX_ATTACHMENT_BYTES) throw new IncidentInvalidError("Files must be 20 MB or smaller")
    if (!ATTACHMENT_TYPES.has(file.type)) throw new IncidentInvalidError("Attach a photo (JPG, PNG, WebP, HEIC) or a PDF")
    const path = `incidents/${v.tenantId}/${id}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`
    await IncidentsRepository.attachments.upload(path, file)
    let doc
    try {
      doc = await IncidentsRepository.attachments.insert(v.tenantId, id, path)
    } catch (e) {
      await IncidentsRepository.attachments.removeFile(path)
      throw e
    }
    const view = toView(row, { users: new Map(), parents: new Map() }, p)
    await logHealthAccess(v, [view], "edit", "incident_report", { type: "incident", id })
    const [url] = await IncidentsRepository.attachments.signedUrls([path])
    return { id: doc.id, name: path.split("/").pop()!.replace(/^\d+_/, ""), url: url ?? null, created_at: doc.created_at }
  },

  async removeAttachment(v: Viewer, classId: string, id: string, documentId: string, p: IncidentPerms): Promise<void> {
    const row = await loadInClass(v, classId, id)
    if (!actionsFor(row, p).attach) throw new IncidentForbiddenError()
    const doc = await IncidentsRepository.attachments.find(v.tenantId, id, documentId)
    if (!doc) throw new IncidentNotFoundError("Attachment not found")
    await IncidentsRepository.attachments.remove(v.tenantId, doc.id, doc.file_url)
  },

  // ── Parent acknowledgement (public, /p/<token>) ─────────────────────────────────────────────

  /** The report as the parent sees it, if the link is valid. Read-only: does not use the link up. */
  async parentView(token: string): Promise<IncidentParentView | null> {
    const found = await openAckLink(token)
    if (!found) return null
    const { row } = found
    return {
      kid_name: row.kid_name ?? "", occurred_at: row.occurred_at, incident_type: row.incident_type, severity: row.severity,
      location_text: row.location_text, description: row.description, first_aid_given: row.first_aid_given,
      action_taken: row.action_taken, kita_name: await IncidentsRepository.tenantName(row.tenant_id),
    }
  },

  /**
   * "I have read this report": uses the link up (once), then moves the incident to acknowledged.
   * Returns why it didn't work otherwise (the page shows one generic message for all of them).
   */
  async acknowledgeByToken(input: unknown, ctx: { ip?: string | null; userAgent?: string | null }, now = new Date()):
    Promise<{ status: "acknowledged" | "invalid" | "expired" | "used" | "not_open" }> {
    const d = acknowledgeSchema.parse(input)
    const found = await openAckLink(d.token, now)
    if (!found) {
      const check = await ParentActionTokensService.verify(d.token, now)
      return { status: check.status === "valid" ? "not_open" : check.status }
    }
    const consumed = await ParentActionTokensService.consume(d.token, ctx, now)
    if (consumed.status !== "consumed") return { status: consumed.status }
    const row = await IncidentsRepository.updateIfStatus(found.row.tenant_id, found.row.id, INCIDENT_TRANSITIONS.acknowledge.from, {
      status: INCIDENT_TRANSITIONS.acknowledge.to, parent_ack_at: now.toISOString(),
      parent_ack_by_parent_id: consumed.record.parent_id, parent_ack_comment: d.comment,
    })
    if (!row) return { status: "not_open" }
    if (row.reviewed_by) {
      NotificationsService.create({
        tenantId: row.tenant_id, recipient: { userId: row.reviewed_by }, type: "incident_acknowledged",
        title: `Parent acknowledged the incident report: ${row.kid_name ?? "a child"}`,
        entityType: "incident", entityId: row.id,
      }).catch(() => {})
    }
    return { status: "acknowledged" }
  },
}

const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024
const ATTACHMENT_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"])

/** A valid incident_ack link whose incident is waiting for the parent (reviewed + notified). */
async function openAckLink(token: string, now = new Date()): Promise<{ row: IncidentRow } | null> {
  const check = await ParentActionTokensService.verify(token, now)
  if (check.status !== "valid") return null
  const r = check.record
  if (r.purpose !== "incident_ack" || r.entity_type !== "incident") return null
  const row = await IncidentsRepository.findById(r.tenant_id, r.entity_id)
  if (!row || row.status !== "reviewed" || !row.notified_at) return null
  return { row }
}
