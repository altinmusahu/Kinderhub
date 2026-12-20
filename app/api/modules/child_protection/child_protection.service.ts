import { randomUUID } from "node:crypto"
import type { SessionPayload } from "@/lib/auth"
import {
  ATTACHMENT_MAX_BYTES, ATTACHMENT_MAX_FILES, ATTACHMENT_MIME_TYPES,
  flowSteps, statusAfterDecision, statusAfterParentMeeting,
  type ConcernStatus, type KesbContact,
} from "@/lib/child-protection"
import { childProtectionAccess } from "@/lib/permissions/child-protection"
import { logRestrictedActivity } from "@/lib/log-activity"
import { SensitiveAccessService } from "../sensitive_access/sensitive_access.service"
import { TenantSettingsService } from "../tenant_settings/tenant_settings.service"
import { NotificationsService } from "../notifications/notifications.service"
import { ChildProtectionRepository } from "./child_protection.repository"
import type {
  ChildProtectionSetup, Concern, ConcernAccessLog, ConcernDetail, ConcernEntryRow, ConcernEntryView,
  ConcernListItem, ReportableChild, StoredAttachment, SubmitReceipt, UploadFile,
} from "./child_protection.types"
import {
  concernStatusFilterSchema, decisionSchema, entrySchema, kesbContactsInputSchema, leadsInputSchema,
  statusSchema, submitConcernSchema,
} from "./child_protection.validation"

// Child protection (restricted, D6). Rules enforced here, for every caller:
//   - Read / work on concerns: the Owner and the named leads only (childProtectionAccess). The check
//     runs BEFORE any concern is loaded, so a refusal reveals nothing (not even whether it exists).
//   - Submit: any active staff member of the tenant; the receipt is all they get back.
//   - Every view and every write is recorded in sensitive_data_access_log before data is returned
//     or written (fails closed).
//   - Activities get the fixed line "Restricted record updated" only; notifications a fixed text.

export class ChildProtectionForbiddenError extends Error {
  constructor(message = "You don't have access to child-protection records") { super(message) }
}
export class ChildProtectionNotFoundError extends Error {
  constructor(message = "Not found") { super(message) }
}
export class ChildProtectionInvalidError extends Error {}

type Session = Pick<SessionPayload, "sub" | "tenant_id">

async function requireAccess(session: Session) {
  const access = await childProtectionAccess(session)
  if (!access.allowed) throw new ChildProtectionForbiddenError()
  return access
}

async function requireOwner(session: Session) {
  const access = await childProtectionAccess(session)
  if (!access.isOwner) throw new ChildProtectionForbiddenError("Only the Owner can name child-protection leads")
  return access
}

function record(session: Session, input: {
  action: "view" | "edit" | "export"
  context: "concern_submit" | "concern_list" | "concern" | "concern_attachment" | "concern_access_log"
  subjectType: "concern" | "tenant"
  subjectId: string
  kidIds: string[]
}) {
  return SensitiveAccessService.record({
    tenantId: session.tenant_id, userId: session.sub, resource: "child_protection", ...input,
  })
}

const kidName = (k: { firstname: string; lastname: string }) => `${k.firstname} ${k.lastname}`.trim()

function safeFileName(name: string): string {
  const base = name.normalize("NFKD").replace(/[^\w.\-]+/g, "_").replace(/_+/g, "_").slice(-80)
  return base || "file"
}

function checkFiles(files: UploadFile[]) {
  if (files.length > ATTACHMENT_MAX_FILES) throw new ChildProtectionInvalidError(`At most ${ATTACHMENT_MAX_FILES} files per entry`)
  for (const f of files) {
    if (!(ATTACHMENT_MIME_TYPES as readonly string[]).includes(f.type)) throw new ChildProtectionInvalidError("Attach PDFs or images only")
    if (f.size <= 0 || f.size > ATTACHMENT_MAX_BYTES) throw new ChildProtectionInvalidError("Files must be at most 20 MB")
  }
}

async function loadConcern(session: Session, id: string): Promise<Concern> {
  const c = await ChildProtectionRepository.concern(session.tenant_id, id)
  if (!c) throw new ChildProtectionNotFoundError()
  return c
}

/** Uploads the files, writes the entry; removes the files again if the entry can't be written. */
async function writeEntry(
  session: Session, concern: Concern,
  entry: Omit<ConcernEntryRow, "id" | "tenant_id" | "concern_id" | "author_id" | "attachments" | "created_at">,
  files: UploadFile[],
): Promise<ConcernEntryRow> {
  checkFiles(files)
  const entryId = randomUUID()
  const stored: StoredAttachment[] = []
  try {
    for (const f of files) {
      const path = `${session.tenant_id}/${concern.id}/${entryId}/${randomUUID()}-${safeFileName(f.name)}`
      await ChildProtectionRepository.upload(path, f.bytes, f.type)
      stored.push({ path, name: f.name.slice(0, 200), mime: f.type, size: f.size })
    }
    return await ChildProtectionRepository.insertEntry({
      id: entryId, tenant_id: session.tenant_id, concern_id: concern.id, author_id: session.sub,
      attachments: stored, ...entry,
    })
  } catch (e) {
    await ChildProtectionRepository.removeFiles(stored.map((s) => s.path)).catch(() => {})
    throw e
  }
}

async function notifyLeads(tenantId: string, concernId: string): Promise<void> {
  const [{ user_ids }, ownerRoles] = await Promise.all([
    TenantSettingsService.get(tenantId, "child_protection.leads"),
    ChildProtectionRepository.ownerRoleIds(tenantId),
  ])
  const leads = await ChildProtectionRepository.activeUsers(tenantId, user_ids)
  const base = {
    tenantId, type: "child_protection" as const,
    // Fixed wording: never the child, the category or the reporter (it may also be emailed).
    title: "New restricted record to review",
    body: "A child-protection concern was submitted. Open Child protection in Kinderhub to review it.",
    entityType: "concern", entityId: concernId, email: true,
  }
  await Promise.all([
    ...leads.map((l) => NotificationsService.create({ ...base, recipient: { userId: l.id } }).catch(() => null)),
    ...ownerRoles.map((roleId) => NotificationsService.create({ ...base, recipient: { roleId } }).catch(() => null)),
  ])
}

function entryView(e: ConcernEntryRow, names: Map<string, string>): ConcernEntryView {
  return {
    id: e.id, concern_id: e.concern_id, entry_type: e.entry_type, occurred_at: e.occurred_at,
    author_id: e.author_id, author_name: names.get(e.author_id) ?? null, body: e.body,
    participants: e.participants, decision: e.decision, from_status: e.from_status, to_status: e.to_status,
    created_at: e.created_at,
    attachments: e.attachments.map((a, index) => ({ index, name: a.name, mime: a.mime, size: a.size })),
  }
}

export const ChildProtectionService = {
  /** Can this user read concerns? (Owner or named lead.) */
  async access(session: Session) {
    return childProtectionAccess(session)
  },

  // ── Any staff member ───────────────────────────────────────────────────────────────────────

  /** Children the report form offers (enrolled or prospect, not left): name and class only. */
  async reportableChildren(session: Session): Promise<ReportableChild[]> {
    const me = await ChildProtectionRepository.activeUsers(session.tenant_id, [session.sub])
    if (me.length === 0) throw new ChildProtectionForbiddenError("Only staff can report a concern")
    const [kids, classes] = await Promise.all([
      ChildProtectionRepository.kids(session.tenant_id),
      ChildProtectionRepository.classes(session.tenant_id),
    ])
    const className = new Map(classes.map((c) => [c.id, c.name]))
    return kids
      .filter((k) => k.status !== "left")
      .map((k) => ({ id: k.id, name: kidName(k), class_name: k.class_id ? className.get(k.class_id) ?? null : null }))
      .sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Step 1: write-only. The submitter gets a receipt, never the record. */
  async submit(session: Session, raw: unknown): Promise<SubmitReceipt> {
    const input = submitConcernSchema.parse(raw)
    const me = await ChildProtectionRepository.activeUsers(session.tenant_id, [session.sub])
    if (me.length === 0) throw new ChildProtectionForbiddenError("Only staff can report a concern")
    const kid = await ChildProtectionRepository.kid(session.tenant_id, input.kid_id)
    if (!kid) throw new ChildProtectionInvalidError("Choose a child of this organisation")

    const id = randomUUID()
    await record(session, { action: "edit", context: "concern_submit", subjectType: "concern", subjectId: id, kidIds: [kid.id] })
    const concern = await ChildProtectionRepository.insertConcern({
      id, tenant_id: session.tenant_id, kid_id: kid.id, observed_at: input.observed_at, observed_by: session.sub,
      category: input.category, description: input.description, child_statements: input.child_statements,
      actions_taken: input.actions_taken, status: "open",
    })
    await logRestrictedActivity(session, concern.id)
    await notifyLeads(session.tenant_id, concern.id).catch(() => {})
    return { id: concern.id, submitted_at: concern.created_at }
  },

  // ── Owner + leads ──────────────────────────────────────────────────────────────────────────

  async list(session: Session, rawStatus?: unknown): Promise<ConcernListItem[]> {
    await requireAccess(session)
    const status = concernStatusFilterSchema.parse(rawStatus ?? undefined)
    const concerns = await ChildProtectionRepository.concerns(session.tenant_id, status)
    const kidIds = [...new Set(concerns.map((c) => c.kid_id))]
    await record(session, { action: "view", context: "concern_list", subjectType: "tenant", subjectId: session.tenant_id, kidIds })
    const [kids, classes, names] = await Promise.all([
      ChildProtectionRepository.kids(session.tenant_id, kidIds),
      ChildProtectionRepository.classes(session.tenant_id),
      ChildProtectionRepository.userNames(session.tenant_id, concerns.map((c) => c.observed_by)),
    ])
    const kidById = new Map(kids.map((k) => [k.id, k]))
    const className = new Map(classes.map((c) => [c.id, c.name]))
    return concerns.map((c) => {
      const k = kidById.get(c.kid_id)
      return {
        id: c.id, kid_id: c.kid_id, kid_name: k ? kidName(k) : "Unknown child",
        class_name: k?.class_id ? className.get(k.class_id) ?? null : null,
        category: c.category, status: c.status, observed_at: c.observed_at,
        observed_by_name: names.get(c.observed_by) ?? null, updated_at: c.updated_at,
      }
    })
  },

  async get(session: Session, id: string): Promise<ConcernDetail> {
    await requireAccess(session)
    const concern = await loadConcern(session, id)
    await record(session, { action: "view", context: "concern", subjectType: "concern", subjectId: concern.id, kidIds: [concern.kid_id] })
    return detail(session, concern)
  },

  /** A note, a consultation (step 2) or a meeting with the parents (moves the status). */
  async addEntry(session: Session, id: string, raw: unknown, files: UploadFile[] = []): Promise<ConcernDetail> {
    await requireAccess(session)
    const input = entrySchema.parse(raw)
    const concern = await loadConcern(session, id)
    if (concern.status === "closed" && input.entry_type !== "note") {
      throw new ChildProtectionInvalidError("This concern is closed: reopen it first, or add a note")
    }
    const next: ConcernStatus = input.entry_type === "parent_meeting" ? statusAfterParentMeeting(concern.status) : concern.status
    await record(session, { action: "edit", context: "concern", subjectType: "concern", subjectId: concern.id, kidIds: [concern.kid_id] })
    await writeEntry(session, concern, {
      entry_type: input.entry_type, occurred_at: input.occurred_at, body: input.body, participants: input.participants,
      decision: null,
      from_status: next !== concern.status ? concern.status : null,
      to_status: next !== concern.status ? next : null,
    }, files)
    const updated = next !== concern.status
      ? await ChildProtectionRepository.updateConcern(session.tenant_id, concern.id, { status: next })
      : concern
    await logRestrictedActivity(session, concern.id)
    return detail(session, updated)
  },

  /** Step 3: monitor / talk to the parents / report to the KESB, with the reasoning. */
  async decide(session: Session, id: string, raw: unknown, files: UploadFile[] = []): Promise<ConcernDetail> {
    await requireAccess(session)
    const input = decisionSchema.parse(raw)
    const concern = await loadConcern(session, id)
    if (concern.status === "closed") throw new ChildProtectionInvalidError("This concern is closed: reopen it first")
    const entries = await ChildProtectionRepository.entries(session.tenant_id, concern.id)
    if (!entries.some((e) => e.entry_type === "consultation")) {
      throw new ChildProtectionInvalidError("Consult a lead first and record the consultation (step 2) before deciding")
    }
    const next = statusAfterDecision(input.decision, concern.status)
    await record(session, { action: "edit", context: "concern", subjectType: "concern", subjectId: concern.id, kidIds: [concern.kid_id] })
    await writeEntry(session, concern, {
      entry_type: "decision", occurred_at: new Date().toISOString(), body: input.reasoning, participants: null,
      decision: input.decision,
      from_status: next !== concern.status ? concern.status : null,
      to_status: next !== concern.status ? next : null,
    }, files)
    const patch: Parameters<typeof ChildProtectionRepository.updateConcern>[2] = { status: next }
    if (input.decision === "report_to_kesb") {
      patch.kesb_reported_at = input.kesb_reported_at
      patch.kesb_reference = input.kesb_reference
    }
    const updated = await ChildProtectionRepository.updateConcern(session.tenant_id, concern.id, patch)
    await logRestrictedActivity(session, concern.id)
    return detail(session, updated)
  },

  /** Close (reason required) or reopen a closed concern. */
  async setStatus(session: Session, id: string, raw: unknown): Promise<ConcernDetail> {
    await requireAccess(session)
    const input = statusSchema.parse(raw)
    const concern = await loadConcern(session, id)
    if (input.status === "closed" && concern.status === "closed") throw new ChildProtectionInvalidError("This concern is already closed")
    if (input.status !== "closed" && concern.status !== "closed") {
      throw new ChildProtectionInvalidError("Only a closed concern can be reopened; other statuses follow the decision and meetings")
    }
    await record(session, { action: "edit", context: "concern", subjectType: "concern", subjectId: concern.id, kidIds: [concern.kid_id] })
    await writeEntry(session, concern, {
      entry_type: "status_change", occurred_at: new Date().toISOString(), body: input.reason, participants: null,
      decision: null, from_status: concern.status, to_status: input.status,
    }, [])
    const updated = await ChildProtectionRepository.updateConcern(session.tenant_id, concern.id, {
      status: input.status, closed_reason: input.status === "closed" ? input.reason : null,
    })
    await logRestrictedActivity(session, concern.id)
    return detail(session, updated)
  },

  /** A 60-second signed URL to one attachment. */
  async attachmentUrl(session: Session, concernId: string, entryId: string, index: number): Promise<string> {
    await requireAccess(session)
    const concern = await loadConcern(session, concernId)
    const entry = await ChildProtectionRepository.entry(session.tenant_id, concern.id, entryId)
    const file = entry?.attachments[index]
    if (!file) throw new ChildProtectionNotFoundError()
    await record(session, { action: "view", context: "concern_attachment", subjectType: "concern", subjectId: concern.id, kidIds: [concern.kid_id] })
    const url = await ChildProtectionRepository.signedUrl(file.path)
    if (!url) throw new ChildProtectionNotFoundError("The file is no longer available")
    return url
  },

  /** Who opened this concern, and when (newest first). */
  async accessLog(session: Session, id: string): Promise<ConcernAccessLog> {
    await requireAccess(session)
    const concern = await loadConcern(session, id)
    await record(session, { action: "view", context: "concern_access_log", subjectType: "concern", subjectId: concern.id, kidIds: [concern.kid_id] })
    return SensitiveAccessService.listForConcern(session.tenant_id, concern.id)
  },

  // ── Setup: leads (Owner only), KESB contacts per location (Owner + leads) ─────────────────

  async setup(session: Session): Promise<ChildProtectionSetup> {
    const access = await requireAccess(session)
    const [leadsSetting, kesb, locations] = await Promise.all([
      TenantSettingsService.get(session.tenant_id, "child_protection.leads"),
      TenantSettingsService.get(session.tenant_id, "child_protection.kesb_contacts"),
      ChildProtectionRepository.locations(session.tenant_id),
    ])
    const [leads, candidates] = await Promise.all([
      ChildProtectionRepository.activeUsers(session.tenant_id, leadsSetting.user_ids),
      access.isOwner ? ChildProtectionRepository.activeUsers(session.tenant_id) : Promise.resolve([]),
    ])
    return {
      is_owner: access.isOwner,
      leads: leads.sort((a, b) => a.name.localeCompare(b.name)),
      candidates: candidates.sort((a, b) => a.name.localeCompare(b.name)),
      locations: locations.sort((a, b) => a.name.localeCompare(b.name)),
      kesb_contacts: kesb.contacts,
    }
  },

  async setLeads(session: Session, raw: unknown): Promise<ChildProtectionSetup> {
    await requireOwner(session)
    const input = leadsInputSchema.parse(raw)
    const valid = await ChildProtectionRepository.activeUsers(session.tenant_id, input.user_ids)
    if (valid.length !== input.user_ids.length) throw new ChildProtectionInvalidError("Choose active staff of this organisation")
    await TenantSettingsService.set(session.tenant_id, "child_protection.leads", input, session.sub)
    return ChildProtectionService.setup(session)
  },

  async setKesbContacts(session: Session, raw: unknown): Promise<ChildProtectionSetup> {
    await requireAccess(session)
    const input = kesbContactsInputSchema.parse(raw)
    const locations = new Set((await ChildProtectionRepository.locations(session.tenant_id)).map((l) => l.id))
    if (input.contacts.some((c) => !locations.has(c.location_id))) throw new ChildProtectionInvalidError("Unknown location")
    await TenantSettingsService.set(session.tenant_id, "child_protection.kesb_contacts", input, session.sub)
    return ChildProtectionService.setup(session)
  },
}

/** The full case for the leads. Callers have checked access and recorded the access. */
async function detail(session: Session, concern: Concern): Promise<ConcernDetail> {
  const [entries, kid, classes, locations, kesb] = await Promise.all([
    ChildProtectionRepository.entries(session.tenant_id, concern.id),
    ChildProtectionRepository.kid(session.tenant_id, concern.kid_id),
    ChildProtectionRepository.classes(session.tenant_id),
    ChildProtectionRepository.locations(session.tenant_id),
    TenantSettingsService.get(session.tenant_id, "child_protection.kesb_contacts"),
  ])
  const names = await ChildProtectionRepository.userNames(session.tenant_id, [concern.observed_by, ...entries.map((e) => e.author_id)])
  const cls = kid?.class_id ? classes.find((c) => c.id === kid.class_id) ?? null : null
  const locationId = cls?.location_id ?? null
  const kesbContact: KesbContact | null = locationId ? kesb.contacts.find((c) => c.location_id === locationId) ?? null : null
  return {
    concern,
    kid: {
      id: concern.kid_id, name: kid ? kidName(kid) : "Unknown child", class_name: cls?.name ?? null,
      location_id: locationId, location_name: locationId ? locations.find((l) => l.id === locationId)?.name ?? null : null,
    },
    observed_by_name: names.get(concern.observed_by) ?? null,
    entries: entries.map((e) => entryView(e, names)),
    steps: flowSteps({
      entryTypes: entries.map((e) => e.entry_type),
      decisions: entries.flatMap((e) => (e.decision ? [e.decision] : [])),
    }),
    kesb_contact: kesbContact,
  }
}
