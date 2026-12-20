import { describe, it, expect, vi, beforeEach } from "vitest"
import { fakeSupabase, type Query } from "../security/fake-supabase"

const T1 = "11111111-1111-4111-8111-111111111111"
const ME = "33333333-3333-4333-8333-333333333333"
const ROLE = "77777777-7777-4777-8777-777777777777"
const OTHER_TENANT_USER = "88888888-8888-4888-8888-888888888888"
const N1 = "99999999-9999-4999-8999-999999999999"

const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof import("../security/fake-supabase").fakeSupabase>,
  emails: [] as unknown[],
  emailEnabled: false,
}))
vi.mock("@/lib/supabase-admin", () => ({ get supabaseAdmin() { return h.db } }))

function resolve(q: Query) {
  if (q.table === "users" && q.columns === "role_id") return { data: { role_id: ROLE }, error: null }
  if (q.table === "users" && q.columns === "id") return { data: q.eq.id === ME && q.eq.tenant_id === T1 ? { id: ME } : null, error: null }
  if (q.table === "users" && q.columns?.startsWith("email")) return { data: [{ email: "me@kita.ch", is_active: true }, { email: "gone@kita.ch", is_active: false }], error: null }
  if (q.table === "users") return { data: { name: "Ana", lastname: "Muster" }, error: null }
  if (q.table === "roles") return { data: q.eq.id === ROLE && q.eq.tenant_id === T1 ? { id: ROLE } : null, error: null }
  if (q.table === "tenant_settings") return { data: h.emailEnabled ? { id: "s", tenant_id: T1, key: "notifications", value: { email_enabled: true } } : null, error: null }
  if (q.table === "notifications" && q.op === "insert") return { data: { id: N1, ...(q.payload as object[])[0] }, error: null }
  if (q.table === "notifications" && q.op === "update") return { data: [{ id: N1 }], error: null }
  return { data: [], error: null }
}

import { NotificationsService, NotificationRecipientError } from "@/app/api/modules/notifications/notifications.service"
import { setEmailSender } from "@/lib/email"
import { logActivity } from "@/lib/log-activity"
import { redactParentLink } from "@/lib/parent-link"
import { notificationHref } from "@/lib/notification-links"
import { documentEntityRefSchema } from "@/app/api/modules/documents/documents.validation"

const session = { sub: ME, tenant_id: T1, email: "me@kita.ch", role: "x", exp: 0 }

beforeEach(() => {
  h.db = fakeSupabase(resolve)
  h.emails = []
  h.emailEnabled = false
  setEmailSender({ async send(m) { h.emails.push(m); return { sent: true, id: "e1" } } })
})

describe("notifications", () => {
  it("creates a notification for a user in the tenant", async () => {
    await NotificationsService.create({ tenantId: T1, recipient: { userId: ME }, type: "general", title: "Hello" })
    const insert = h.db.queries.find((q) => q.table === "notifications" && q.op === "insert")
    expect(insert?.payload).toEqual([{ tenant_id: T1, user_id: ME, role_id: null, type: "general", title: "Hello", body: null, entity_type: null, entity_id: null }])
  })
  it("refuses a recipient from another tenant and writes nothing", async () => {
    await expect(NotificationsService.create({ tenantId: T1, recipient: { userId: OTHER_TENANT_USER }, type: "general", title: "x" }))
      .rejects.toBeInstanceOf(NotificationRecipientError)
    expect(h.db.queries.some((q) => q.table === "notifications")).toBe(false)
  })
  it("rejects both or neither recipient, unknown types and half an entity link", async () => {
    await expect(NotificationsService.create({ tenantId: T1, recipient: { userId: ME, roleId: ROLE } as never, type: "general", title: "x" })).rejects.toThrow()
    await expect(NotificationsService.create({ tenantId: T1, recipient: { userId: ME }, type: "spam" as never, title: "x" })).rejects.toThrow()
    await expect(NotificationsService.create({ tenantId: T1, recipient: { userId: ME }, type: "general", title: "x", entityType: "kid" })).rejects.toThrow()
  })
  it("emails only when asked AND the tenant has email enabled; active users only", async () => {
    await NotificationsService.create({ tenantId: T1, recipient: { roleId: ROLE }, type: "general", title: "Hi", email: true })
    expect(h.emails).toEqual([])
    h.emailEnabled = true
    await NotificationsService.create({ tenantId: T1, recipient: { roleId: ROLE }, type: "general", title: "Hi", email: true })
    expect(h.emails).toEqual([{ tenantId: T1, to: "me@kita.ch", subject: "Hi", text: "Hi" }])
  })
  it("a failing email never fails the notification", async () => {
    h.emailEnabled = true
    setEmailSender({ async send() { throw new Error("smtp down") } })
    await expect(NotificationsService.create({ tenantId: T1, recipient: { userId: ME }, type: "general", title: "Hi", email: true })).resolves.toMatchObject({ id: N1 })
  })
  it("the stub sender sends nothing", async () => {
    const { sendEmail } = await import("@/lib/email")
    setEmailSender()
    expect(await sendEmail({ tenantId: T1, to: "a@b.ch", subject: "s", text: "t" })).toEqual({ sent: false, reason: "not_configured" })
  })
  it("lists the user's own and their role's notifications, tenant scoped", async () => {
    await NotificationsService.listForUser(T1, ME)
    const list = h.db.queries.filter((q) => q.table === "notifications")
    expect(list).toHaveLength(2)
    for (const q of list) {
      expect(q.eq.tenant_id).toBe(T1)
      expect(q.or).toBe(`user_id.eq.${ME},role_id.eq.${ROLE}`)
    }
    expect(list[1].is).toEqual({ read_at: null })
  })
  it("marks read only unread rows the user can see", async () => {
    await NotificationsService.markRead(T1, ME, N1)
    const q = h.db.queries.find((x) => x.table === "notifications" && x.op === "update")
    expect(q).toMatchObject({ eq: { tenant_id: T1, id: N1 }, or: `user_id.eq.${ME},role_id.eq.${ROLE}`, is: { read_at: null } })
  })
})

describe("logActivity action / metadata", () => {
  const inserted = () => (h.db.queries.find((q) => q.table === "activities")?.payload as Record<string, unknown>[])[0]
  it("existing calls store the action they already pass, metadata null", async () => {
    await logActivity(session, "added", "Child", "Mia", { id: N1 })
    expect(inserted()).toMatchObject({ action: "added", metadata: null, entity_type: "Child", entity_id: N1, tenant_id: T1 })
  })
  it("accepts a finer action and metadata", async () => {
    await logActivity(session, "updated", "Contract", "C-1", { id: N1 }, { action: "signed", metadata: { status: "signed", count: 1 } })
    expect(inserted()).toMatchObject({ action: "signed", metadata: { status: "signed", count: 1 } })
  })
  it("invalid extras are dropped; the activity is still logged and the request never crashes", async () => {
    await expect(logActivity(session, "updated", "Contract", "C-1", { id: N1 }, { metadata: { nested: { a: 1 } } as never })).resolves.toBeUndefined()
    expect(inserted()).toMatchObject({ action: "updated", metadata: null, entity_id: N1 })
  })
})

describe("documents entity link", () => {
  it("needs both a known type and a UUID", () => {
    expect(documentEntityRefSchema.safeParse({ entity_type: "incident", entity_id: N1 }).success).toBe(true)
    expect(documentEntityRefSchema.safeParse({ entity_type: "incident" }).success).toBe(false)
    expect(documentEntityRefSchema.safeParse({ entity_type: "kid", entity_id: N1 }).success).toBe(false)
  })
})

describe("small helpers", () => {
  it("analytics never sees a parent-link token", () => {
    expect(redactParentLink("https://kinderhub.app/p/abcDEF_-123?x=1")).toBe("https://kinderhub.app/p/[token]?x=1")
    expect(redactParentLink("https://kinderhub.app/dashboard/kids/1")).toBe("https://kinderhub.app/dashboard/kids/1")
  })
  it("notification links go only to known record pages", () => {
    expect(notificationHref("kid", N1)).toBe(`/dashboard/kids/${N1}`)
    expect(notificationHref("unknown", N1)).toBeNull()
    expect(notificationHref(null, null)).toBeNull()
  })
})
