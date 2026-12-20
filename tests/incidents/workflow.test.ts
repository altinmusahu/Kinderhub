import { describe, it, expect, vi, beforeEach } from "vitest"
import { ZodError } from "zod"

const T1 = "11111111-1111-4111-8111-111111111111"
const LEAD = "22222222-2222-4222-8222-222222222222"
const ASSISTANT = "33333333-3333-4333-8333-333333333333"
const CLASS = "55555555-5555-4555-8555-555555555555"
const OTHER_CLASS = "55555555-5555-4555-8555-555555555556"
const KID = "66666666-6666-4666-8666-666666666666"
const FAMILY = "44444444-4444-4444-8444-444444444444"
const MOM = "99999999-9999-4999-8999-999999999991"
const STRANGER = "99999999-9999-4999-8999-999999999995"
const OWNER_ROLE = "77777777-7777-4777-8777-777777777771"
const ADMIN_ROLE = "77777777-7777-4777-8777-777777777772"
const DAY = 24 * 3_600_000

type Row = Record<string, unknown> & { id: string; status: string }
type TokenRow = Record<string, unknown> & { token_hash: string; used_at: string | null; expires_at: string }

const h = vi.hoisted(() => ({
  incidents: [] as Row[],
  tokens: [] as TokenRow[],
  notifications: [] as Record<string, unknown>[],
  logged: [] as Record<string, unknown>[],
  emails: [] as Record<string, unknown>[],
  seq: 0,
}))

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }))
vi.mock("@/app/api/modules/notifications/notifications.service", () => ({
  NotificationsService: { create: vi.fn(async (n: Record<string, unknown>) => { h.notifications.push(n); return { id: "n" } }) },
}))
vi.mock("@/app/api/modules/sensitive_access/sensitive_access.service", () => ({
  SensitiveAccessService: { record: vi.fn(async (r: Record<string, unknown>) => { h.logged.push(r) }) },
}))
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(async (m: Record<string, unknown>) => { h.emails.push(m); return { sent: false, reason: "not_configured" } }) }))
vi.mock("@/app/api/modules/tenant_settings/tenant_settings.repository", () => ({
  TenantSettingsRepository: { findOne: async () => null, findAll: async () => [] },
}))
vi.mock("@/app/api/modules/parent_action_tokens/parent_action_tokens.repository", () => {
  const pub = (r: TokenRow) => { const c: Record<string, unknown> = structuredClone(r); delete c.token_hash; return c }
  return {
    ParentActionTokensRepository: {
      async insert(row: TokenRow) { const full: TokenRow = { id: `t${++h.seq}`, used_ip: null, used_user_agent: null, created_at: "x", ...row, used_at: null }; h.tokens.push(full); return pub(full) },
      async findByHash(hash: string) { const r = h.tokens.find((t) => t.token_hash === hash); return r ? pub(r) : null },
      async markUsed(hash: string, nowIso: string, ip: string | null, ua: string | null) {
        const r = h.tokens.find((t) => t.token_hash === hash && t.used_at === null && t.expires_at > nowIso)
        if (!r) return null
        Object.assign(r, { used_at: nowIso, used_ip: ip, used_user_agent: ua })
        return pub(r)
      },
      async parentInTenant(tenantId: string, parentId: string) { return tenantId === T1 && parentId === MOM },
    },
  }
})
vi.mock("@/app/api/modules/incidents/incidents.repository", async (orig) => {
  const real = await orig<typeof import("@/app/api/modules/incidents/incidents.repository")>()
  const view = (r: Row) => real.toIncident(structuredClone({ ...r, kids: { firstname: "Mia", lastname: "Keller" } }) as never)
  const files: { id: string; incident: string; file_url: string; created_at: string }[] = []
  return {
    toIncident: real.toIncident,
    IncidentsRepository: {
      async findByClass(t: string, c: string) { return h.incidents.filter((r) => r.tenant_id === t && r.class_id === c).map(view) },
      async findByKid(t: string, k: string) { return h.incidents.filter((r) => r.tenant_id === t && r.kid_id === k).map(view) },
      async findById(t: string, id: string) { const r = h.incidents.find((x) => x.tenant_id === t && x.id === id); return r ? view(r) : null },
      async insert(row: Record<string, unknown>) {
        const r: Row = { id: crypto.randomUUID(), created_at: "2026-12-20", updated_at: null, reviewed_by: null, reviewed_at: null,
          parent_ack_at: null, parent_ack_by_parent_id: null, parent_ack_comment: null, notified_at: null, notified_method: null,
          parent_notified: false, status: "submitted", ...row } as Row
        h.incidents.push(r)
        return view(r)
      },
      // Same contract as the SQL: the status check and the update are one step.
      async updateIfStatus(t: string, id: string, from: string[], patch: Record<string, unknown>) {
        const r = h.incidents.find((x) => x.tenant_id === t && x.id === id && from.includes(x.status))
        if (!r) return null
        Object.assign(r, patch)
        return view(r)
      },
      async deleteIfStatus(t: string, id: string, from: string[]) {
        const i = h.incidents.findIndex((x) => x.tenant_id === t && x.id === id && from.includes(x.status))
        if (i < 0) return false
        h.incidents.splice(i, 1)
        return true
      },
      async userNames() { return new Map([[LEAD, "Lea Lead"], [ASSISTANT, "Ali Assist"]]) },
      async parentNames() { return new Map([[MOM, "Mara Keller"]]) },
      async kid(t: string, id: string) { return t === T1 && id === KID ? { id: KID, firstname: "Mia", lastname: "Keller", family_id: FAMILY, class_id: CLASS } : null },
      async guardian(t: string, parentId: string, familyId: string | null) {
        return t === T1 && parentId === MOM && familyId === FAMILY ? { id: MOM, firstname: "Mara", lastname: "Keller", email: "mara@example.ch" } : null
      },
      async escalationRoleIds() { return [OWNER_ROLE, ADMIN_ROLE] },
      async tenantName() { return "Kita Sonnenschein" },
      attachments: {
        async list(_t: string, id: string) { return files.filter((f) => f.incident === id) },
        async remove() {}, async signedUrls(p: string[]) { return p.map(() => null) },
      },
    },
  }
})

import { IncidentsService, INCIDENT_ACK_TTL_HOURS, canTransition, actionsFor, type IncidentPerms } from "@/app/api/modules/incidents/incidents.service"
import { normaliseIncidentType, normaliseSeverity } from "@/app/api/modules/incidents/incidents.validation"

const full = { view: true, edit: true, full: false }
const none = { view: false, edit: false, full: false }
/** Lead teacher of the class: reports and reviews; incident_health own_only. */
const lead: IncidentPerms = { canView: true, canEdit: true, canReview: true, canDelete: false, health: full }
/** Assistant: reports, can't review. */
const assistant: IncidentPerms = { canView: true, canEdit: true, canReview: false, canDelete: false, health: full }
/** A role that can see incidents but not their health details. */
const noHealth: IncidentPerms = { canView: true, canEdit: true, canReview: false, canDelete: false, health: none }
const admin: IncidentPerms = { canView: true, canEdit: true, canReview: true, canDelete: true, health: { view: true, edit: true, full: true } }

const asLead = { tenantId: T1, userId: LEAD }
const asAssistant = { tenantId: T1, userId: ASSISTANT }
const origin = { origin: "https://kinderhub.app" }

const report = (over: Record<string, unknown> = {}) => ({
  kid_id: KID, incident_type: "injury", severity: "minor", occurred_at: new Date(Date.now() - 3_600_000).toISOString(),
  description: "Fell from the slide, grazed knee.", first_aid_given: "Cleaned, plaster", ...over,
})

async function reviewedAndNotified() {
  const i = await IncidentsService.create(asAssistant, CLASS, report() as never, assistant)
  await IncidentsService.transition(asLead, CLASS, i.id, { action: "review" }, lead, origin)
  const { link } = await IncidentsService.transition(asLead, CLASS, i.id, { action: "notify", method: "email", parent_id: MOM }, lead, origin)
  return { id: i.id, token: link!.url.split("/p/")[1] }
}

beforeEach(() => {
  h.incidents = []; h.tokens = []; h.notifications = []; h.logged = []; h.emails = []
  vi.useRealTimers()
})

describe("transition table", () => {
  it("allows only the documented order", () => {
    expect(canTransition("draft", "submit")).toBe(true)
    expect(canTransition("submitted", "review")).toBe(true)
    expect(canTransition("reviewed", "notify")).toBe(true)
    expect(canTransition("reviewed", "acknowledge")).toBe(true)
    expect(canTransition("acknowledged", "close")).toBe(true)
    for (const [s, a] of [["draft", "review"], ["submitted", "notify"], ["submitted", "close"], ["reviewed", "close"], ["closed", "review"], ["acknowledged", "notify"], ["draft", "acknowledge"]] as const) {
      expect(canTransition(s, a)).toBe(false)
    }
  })
  it("reviewing and closing are for reviewers only; health types need incident_health edit to edit", () => {
    expect(actionsFor({ status: "submitted", incident_type: "injury" }, assistant)).toMatchObject({ review: false, edit: true })
    expect(actionsFor({ status: "submitted", incident_type: "injury" }, lead)).toMatchObject({ review: true })
    expect(actionsFor({ status: "acknowledged", incident_type: "behaviour" }, assistant).close).toBe(false)
    expect(actionsFor({ status: "acknowledged", incident_type: "behaviour" }, lead).close).toBe(true)
    expect(actionsFor({ status: "submitted", incident_type: "injury" }, noHealth)).toMatchObject({ edit: false, attach: false })
    expect(actionsFor({ status: "submitted", incident_type: "behaviour" }, noHealth)).toMatchObject({ edit: true })
  })
})

describe("full flow: submitted → reviewed → parent notified → acknowledged → closed", () => {
  it("walks the whole flow", async () => {
    const created = await IncidentsService.create(asAssistant, CLASS, report() as never, assistant)
    expect(created.status).toBe("submitted")

    const reviewed = await IncidentsService.transition(asLead, CLASS, created.id, { action: "review" }, lead, origin)
    expect(reviewed.incident).toMatchObject({ status: "reviewed", reviewed_by: LEAD })
    expect(reviewed.incident.reviewed_at).toBeTruthy()

    const notified = await IncidentsService.transition(asLead, CLASS, created.id, { action: "notify", method: "email", parent_id: MOM }, lead, origin)
    expect(notified.incident).toMatchObject({ status: "reviewed", notified_method: "email", parent_notified: true })
    expect(notified.incident.notified_at).toBeTruthy()
    expect(notified.link!.url).toMatch(/^https:\/\/kinderhub\.app\/p\/[A-Za-z0-9_-]{43}$/)
    expect(h.emails).toHaveLength(1)
    expect(h.emails[0]).toMatchObject({ to: "mara@example.ch" })
    expect(String(h.emails[0].text)).not.toContain("grazed") // no details in the email, only the link

    const token = notified.link!.url.split("/p/")[1]
    expect(await IncidentsService.acknowledgeByToken({ token, read: true, comment: "Thanks for letting us know" }, { ip: "203.0.113.9", userAgent: "UA" }))
      .toEqual({ status: "acknowledged" })
    const acked = h.incidents[0]
    expect(acked).toMatchObject({ status: "acknowledged", parent_ack_by_parent_id: MOM, parent_ack_comment: "Thanks for letting us know" })
    expect(h.notifications.at(-1)).toMatchObject({ recipient: { userId: LEAD }, type: "incident_acknowledged" })

    const closed = await IncidentsService.transition(asLead, CLASS, created.id, { action: "close" }, lead, origin)
    expect(closed.incident.status).toBe("closed")
  })

  it("a draft must be submitted before review", async () => {
    const d = await IncidentsService.create(asAssistant, CLASS, report({ submit: false }) as never, assistant)
    expect(d.status).toBe("draft")
    await expect(IncidentsService.transition(asLead, CLASS, d.id, { action: "review" }, lead, origin)).rejects.toThrow(/can't be reviewed/)
    await IncidentsService.transition(asAssistant, CLASS, d.id, { action: "submit" }, assistant, origin)
    expect(h.incidents[0].status).toBe("submitted")
  })

  it("can't skip steps", async () => {
    const i = await IncidentsService.create(asAssistant, CLASS, report() as never, assistant)
    await expect(IncidentsService.transition(asLead, CLASS, i.id, { action: "notify", method: "phone", parent_id: MOM }, lead, origin)).rejects.toThrow(/can't be sent/)
    await expect(IncidentsService.transition(asLead, CLASS, i.id, { action: "close" }, lead, origin)).rejects.toThrow(/can't be closed/)
    await IncidentsService.transition(asLead, CLASS, i.id, { action: "review" }, lead, origin)
    await expect(IncidentsService.transition(asLead, CLASS, i.id, { action: "close" }, lead, origin)).rejects.toThrow(/can't be closed/)
    expect(h.incidents[0].status).toBe("reviewed")
  })

  it("an assistant can't review or close", async () => {
    const i = await IncidentsService.create(asAssistant, CLASS, report() as never, assistant)
    await expect(IncidentsService.transition(asAssistant, CLASS, i.id, { action: "review" }, assistant, origin)).rejects.toThrow(/permission/)
    expect(h.incidents[0].status).toBe("submitted")
  })

  it("two simultaneous reviews: exactly one wins", async () => {
    const i = await IncidentsService.create(asAssistant, CLASS, report() as never, assistant)
    const results = await Promise.allSettled([
      IncidentsService.transition(asLead, CLASS, i.id, { action: "review" }, lead, origin),
      IncidentsService.transition(asLead, CLASS, i.id, { action: "review" }, lead, origin),
    ])
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
  })

  it("the parent must be a guardian of the child; email needs an address", async () => {
    const i = await IncidentsService.create(asAssistant, CLASS, report() as never, assistant)
    await IncidentsService.transition(asLead, CLASS, i.id, { action: "review" }, lead, origin)
    await expect(IncidentsService.transition(asLead, CLASS, i.id, { action: "notify", method: "phone", parent_id: STRANGER }, lead, origin)).rejects.toThrow(/guardian/)
    expect(h.incidents[0].notified_at).toBeNull()
    expect(h.tokens).toHaveLength(0)
  })

  it("an incident is only reachable through its own class", async () => {
    const i = await IncidentsService.create(asAssistant, CLASS, report() as never, assistant)
    await expect(IncidentsService.transition(asLead, OTHER_CLASS, i.id, { action: "review" }, lead, origin)).rejects.toThrow(/not found/)
  })

  it("a child from another class can't be reported here", async () => {
    await expect(IncidentsService.create(asLead, OTHER_CLASS, report() as never, lead)).rejects.toThrow(/isn't in this class/)
  })
})

describe("parent acknowledgement link", () => {
  it("is valid for 14 days", async () => {
    expect(INCIDENT_ACK_TTL_HOURS).toBe(336)
    const before = Date.now()
    await reviewedAndNotified()
    const expires = new Date(h.tokens[0].expires_at).getTime()
    expect(expires - before).toBeGreaterThanOrEqual(14 * DAY - 1000)
    expect(expires - before).toBeLessThanOrEqual(14 * DAY + 5000)
    expect(h.tokens[0]).toMatchObject({ purpose: "incident_ack", entity_type: "incident", parent_id: MOM })
  })

  it("works once: a second acknowledgement is refused and changes nothing", async () => {
    const { token } = await reviewedAndNotified()
    expect((await IncidentsService.acknowledgeByToken({ token, read: true, comment: "first" }, {})).status).toBe("acknowledged")
    expect((await IncidentsService.acknowledgeByToken({ token, read: true, comment: "second" }, {})).status).not.toBe("acknowledged")
    expect(h.incidents[0].parent_ack_comment).toBe("first")
    expect(await IncidentsService.parentView(token)).toBeNull()
  })

  it("expires after 14 days, and the incident stays waiting", async () => {
    const { token } = await reviewedAndNotified()
    const later = (ms: number) => new Date(Date.now() + ms)
    expect(await IncidentsService.parentView(token)).not.toBeNull()
    expect((await IncidentsService.acknowledgeByToken({ token, read: true }, {}, later(14 * DAY + 60_000))).status).toBe("expired")
    expect(h.incidents[0].status).toBe("reviewed")
    expect(h.tokens[0].used_at).toBeNull()
  })

  it("still works just before expiry", async () => {
    const { token } = await reviewedAndNotified()
    expect((await IncidentsService.acknowledgeByToken({ token, read: true }, {}, new Date(Date.now() + 14 * DAY - 60_000))).status).toBe("acknowledged")
  })

  it("needs the box ticked", async () => {
    const { token } = await reviewedAndNotified()
    await expect(IncidentsService.acknowledgeByToken({ token, read: false }, {})).rejects.toBeInstanceOf(ZodError)
    expect(h.tokens[0].used_at).toBeNull()
  })

  it("viewing the report does not use the link up, and shows no internal fields", async () => {
    const { token } = await reviewedAndNotified()
    const v = await IncidentsService.parentView(token)
    expect(v).toMatchObject({ kid_name: "Mia Keller", description: "Fell from the slide, grazed knee.", kita_name: "Kita Sonnenschein" })
    expect(v).not.toHaveProperty("witnesses_text")
    expect(v).not.toHaveProperty("follow_up_notes")
    expect(h.tokens[0].used_at).toBeNull()
  })

  it("an unknown token is refused", async () => {
    expect((await IncidentsService.acknowledgeByToken({ token: "A".repeat(43), read: true }, {})).status).toBe("invalid")
  })
})

describe("escalation to Owner/Admin", () => {
  it("serious, allergy_reaction and medication_error notify both roles, naming only the child", async () => {
    for (const over of [{ severity: "serious" }, { incident_type: "allergy_reaction" }, { incident_type: "medication_error" }]) {
      h.notifications = []
      await IncidentsService.create(asAssistant, CLASS, report(over) as never, assistant)
      expect(h.notifications.map((n) => (n.recipient as { roleId: string }).roleId).sort()).toEqual([OWNER_ROLE, ADMIN_ROLE])
      for (const n of h.notifications) {
        expect(n).toMatchObject({ type: "incident_review", entityType: "incident" })
        expect(`${n.title} ${n.body}`).not.toMatch(/slide|knee|allerg|medication|serious/i)
      }
    }
  })
  it("minor injuries and drafts don't", async () => {
    await IncidentsService.create(asAssistant, CLASS, report() as never, assistant)
    await IncidentsService.create(asAssistant, CLASS, report({ severity: "serious", submit: false }) as never, assistant)
    expect(h.notifications).toEqual([])
  })
  it("a serious draft escalates when it is submitted", async () => {
    const d = await IncidentsService.create(asAssistant, CLASS, report({ severity: "serious", submit: false }) as never, assistant)
    await IncidentsService.transition(asAssistant, CLASS, d.id, { action: "submit" }, assistant, origin)
    expect(h.notifications).toHaveLength(2)
  })
})

describe("health details (incident_health, D6)", () => {
  it("hides health details without incident_health and logs nothing", async () => {
    await IncidentsService.create(asLead, CLASS, report() as never, lead)
    h.logged = []
    const [v] = await IncidentsService.listForClass(asAssistant, CLASS, noHealth)
    expect(v).toMatchObject({ is_health: true, details_hidden: true, description: null, first_aid_given: null })
    expect(h.logged).toEqual([])
  })
  it("shows them with incident_health and logs the view first", async () => {
    await IncidentsService.create(asLead, CLASS, report() as never, lead)
    h.logged = []
    const [v] = await IncidentsService.listForClass(asLead, CLASS, lead)
    expect(v.description).toBe("Fell from the slide, grazed knee.")
    expect(h.logged).toEqual([expect.objectContaining({ resource: "incident_health", action: "view", context: "class_incidents", subjectType: "class", subjectId: CLASS, kidIds: [KID] })])
  })
  it("non-health incidents are visible to every incidents viewer and not logged", async () => {
    await IncidentsService.create(asLead, CLASS, report({ incident_type: "behaviour", description: "Bit a friend" }) as never, lead)
    h.logged = []
    const [v] = await IncidentsService.listForClass(asAssistant, CLASS, noHealth)
    expect(v).toMatchObject({ details_hidden: false, description: "Bit a friend" })
    expect(h.logged).toEqual([])
  })
  it("reporting a health-type incident needs incident_health edit", async () => {
    await expect(IncidentsService.create(asAssistant, CLASS, report() as never, noHealth)).rejects.toThrow(/Incident health details/)
    expect(h.incidents).toHaveLength(0)
  })
  it("the printable report counts as an export", async () => {
    const i = await IncidentsService.create(asLead, CLASS, report() as never, lead)
    h.logged = []
    await IncidentsService.getReport(asLead, i.id, async () => admin)
    expect(h.logged).toEqual([expect.objectContaining({ action: "export", context: "incident_report", subjectType: "incident", subjectId: i.id })])
  })
})

describe("editing and deleting", () => {
  it("report fields lock after review; follow-up stays editable until closed", async () => {
    const { id } = await reviewedAndNotified()
    await expect(IncidentsService.update(asLead, CLASS, id, { description: "changed" }, lead)).rejects.toThrow(/can't be changed/)
    const v = await IncidentsService.update(asLead, CLASS, id, { follow_up_needed: true, follow_up_notes: "Check knee on Monday" }, lead)
    expect(v).toMatchObject({ follow_up_needed: true, follow_up_notes: "Check knee on Monday" })
  })
  it("closed incidents can't be changed at all", async () => {
    const { id, token } = await reviewedAndNotified()
    await IncidentsService.acknowledgeByToken({ token, read: true }, {})
    await IncidentsService.transition(asLead, CLASS, id, { action: "close" }, lead, origin)
    await expect(IncidentsService.update(asLead, CLASS, id, { follow_up_notes: "late" }, lead)).rejects.toThrow(/closed/)
  })
  it("only draft/submitted incidents can be deleted, and only with incidents full", async () => {
    const i = await IncidentsService.create(asLead, CLASS, report() as never, lead)
    await expect(IncidentsService.remove(asLead, CLASS, i.id, lead)).rejects.toThrow(/permission/)
    await IncidentsService.transition(asLead, CLASS, i.id, { action: "review" }, lead, origin)
    await expect(IncidentsService.remove(asLead, CLASS, i.id, admin)).rejects.toThrow(/kept as a record/)
    const j = await IncidentsService.create(asLead, CLASS, report() as never, lead)
    await IncidentsService.remove(asLead, CLASS, j.id, admin)
    expect(h.incidents.map((x) => x.id)).toEqual([i.id])
  })
  it("rejects a time in the future and unknown types", async () => {
    await expect(IncidentsService.create(asLead, CLASS, report({ occurred_at: new Date(Date.now() + DAY).toISOString() }) as never, lead)).rejects.toBeInstanceOf(ZodError)
    await expect(IncidentsService.create(asLead, CLASS, report({ incident_type: "Injury" }) as never, lead)).rejects.toBeInstanceOf(ZodError)
  })
})

describe("legacy values (mapping migration + read path)", () => {
  it("maps the old form's values", () => {
    expect(["Injury", "Illness", "Behavior", "Allergy reaction", "Other", "Something odd"].map(normaliseIncidentType))
      .toEqual(["injury", "illness", "behaviour", "allergy_reaction", "other", "other"])
    expect(["Low", "Medium", "High", "serious"].map(normaliseSeverity)).toEqual(["minor", "moderate", "serious", "serious"])
  })
})
