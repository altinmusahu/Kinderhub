import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeSupabase } from "../security/fake-supabase"
import { consentChecks, consentState, currentPurposes, decisionsFor, DEFAULT_PURPOSES, type Decision } from "@/lib/consent"
import { TenantSettingsService } from "@/app/api/modules/tenant_settings/tenant_settings.service"
import { ConsentService } from "@/app/api/modules/kid_consents/kid_consents.service"
import { ConsentConflict } from "@/app/api/modules/kid_consents/kid_consents.types"
import { catalogSchema, decisionsSchema, staffConsentSchema } from "@/app/api/modules/kid_consents/kid_consents.validation"
import { ClassHubPostsService } from "@/app/api/modules/class_hub_posts/class_hub_posts.service"
import { createClassHubPostSchema, updateClassHubPostSchema } from "@/app/api/modules/class_hub_posts/class_hub_posts.validation"
import { createClassEventSchema } from "@/app/api/modules/class_events/class_events.validation"
import { hashToken } from "@/app/api/modules/parent_action_tokens/parent_action_tokens.service"
import { documentCategorySchema } from "@/app/api/modules/documents/documents.validation"
import { POST } from "@/app/api/parent-actions/consent/route"

const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof import("../security/fake-supabase").fakeSupabase>,
  rpc: vi.fn(), log: vi.fn(),
}))
vi.mock("@/lib/supabase-admin", () => ({ get supabaseAdmin() { return { ...h.db, rpc: h.rpc } } }))
vi.mock("@/lib/log-activity", () => ({ logActivity: h.log }))

const tenant = "11111111-1111-4111-8111-111111111111"
const parent = "22222222-2222-4222-8222-222222222222"
const kid = "33333333-3333-4333-8333-333333333333"
const other = "44444444-4444-4444-8444-444444444444"
const family = "55555555-5555-4555-8555-555555555555"
const cls = "66666666-6666-4666-8666-666666666666"
const token = "t".repeat(43)
const photo: Decision = { purpose_key: "photos_internal_app", purpose_version: 1, status: "granted" }
const choices = { token, language: "fr", decisions: [photo] }
const link = { tenant_id: tenant, purpose: "consent", entity_type: "kid", entity_id: kid, parent_id: parent, expires_at: "2100-01-01" }
const guardian = { id: parent, family_id: family, firstname: "Alex", lastname: "G", email: "alex@example.test", phone_number: "+4100" }
const child = { id: kid, family_id: family, firstname: "Ada", lastname: "G" }
const grant = { ...photo, kid_id: kid, given_by_parent_id: parent }
const post = createClassHubPostSchema.parse({
  tenant_id: tenant, class_id: cls, author_id: "staff", body: "Today", post_type: "Info", tagged_kid_ids: [kid],
})
const request = (payload: unknown) => POST(new Request("http://localhost/api/parent-actions/consent", {
  method: "POST", body: JSON.stringify(payload),
}))
let data: Record<string, unknown>

beforeEach(() => {
  vi.clearAllMocks()
  h.rpc.mockResolvedValue({ data: true, error: null })
  data = {
    tenant_settings: { id: "s", updated_at: "then", tenant_id: tenant, value: DEFAULT_PURPOSES },
    parent_action_tokens: link, parents: [guardian], current_kid_consents: [grant],
    class_hub_posts: [{ ...post, id: "post" }],
  }
  h.db = fakeSupabase(q => {
    if (q.table === "kids") return { data: q.eq.id ? child : [child, { ...child, id: other, firstname: "Ben" }], error: null }
    if (q.op === "insert") return { data: (q.payload as object[])[0], error: null }
    return { data: data[q.table], error: null }
  })
})

describe("versioned consent", () => {
  it("keeps the migration seed, settings and supported keys in sync", () => {
    const sql = readFileSync("supabase/migrations/20261220230000_consent_purposes.sql", "utf8")
    const seed = catalogSchema.parse(JSON.parse(sql.split("$seed$")[1]))
    expect(seed).toEqual(DEFAULT_PURPOSES)
    expect(seed).toHaveLength(8)
    expect(catalogSchema.safeParse([...seed, seed[0]]).success).toBe(false)
    expect(catalogSchema.safeParse(seed.slice(1)).success).toBe(false)
    expect(documentCategorySchema.parse("consent")).toBe("consent")
  })

  it("never assumes an unanswered purpose is a grant and rejects duplicate decisions", () => {
    expect(decisionsFor(DEFAULT_PURPOSES, {})).toEqual([])
    expect(decisionsFor(DEFAULT_PURPOSES, { photos_internal_app: "granted" })).toEqual([photo])
    expect(decisionsSchema.safeParse([photo, photo]).success).toBe(false)
    expect(decisionsSchema.safeParse([{ ...photo, purpose_key: "anything" }]).success).toBe(false)
    expect(consentState(DEFAULT_PURPOSES[0])).toBe("missing")
  })

  it("increments only the changed purpose, preserving every earlier language and version", async () => {
    const revised = { ...DEFAULT_PURPOSES[0], text: { ...DEFAULT_PURPOSES[0].text, de: "Neue Version" } }
    await ConsentService.revise(tenant, "staff", revised)
    const update = h.db.queries.find(q => q.op === "update")!
    expect(update.eq).toMatchObject({ tenant_id: tenant, updated_at: "then", key: "consent.purposes" })
    const next = catalogSchema.parse((update.payload as { value: unknown }).value)
    expect(next).toEqual([...DEFAULT_PURPOSES, { ...revised, version: 2 }])
    expect(currentPurposes(next)).toHaveLength(8)
    expect(consentState(currentPurposes(next)[0], photo)).toBe("outdated")
    data.tenant_settings = { value: next }
    await expect(ConsentService.hasConsent(tenant, kid, "photos_internal_app")).resolves.toBe(false)
    await expect(ConsentService.revise(tenant, "staff", revised)).rejects.toThrow(ConsentConflict)
  })

  it("prevents the generic settings writer from rewriting consent history", async () => {
    await expect(TenantSettingsService.set(tenant, "consent.purposes", DEFAULT_PURPOSES, "staff")).rejects.toThrow("revise")
    expect(h.db.queries).toEqual([])
  })

  it("fails closed on a corrupt catalog", async () => {
    data.tenant_settings = { value: [] }
    await expect(ConsentService.matrix(tenant, cls)).rejects.toThrow(ConsentConflict)
  })
})

describe("class safeguards", () => {
  it("accepts only current, in-class grants, and never includes guardian data in the matrix", async () => {
    const matrix = await ConsentService.matrix(tenant, cls)
    const { hasConsent, missing } = consentChecks(matrix)
    expect(hasConsent(kid, "photos_internal_app")).toBe(true)
    expect(hasConsent(other, "photos_internal_app")).toBe(false)
    expect(missing("outings_local")).toEqual(["Ada G", "Ben G"])
    expect(JSON.stringify(matrix)).not.toContain(parent)
    expect(h.db.queries.every(q => q.eq.tenant_id === tenant)).toBe(true)
    expect(h.db.queries.find(q => q.table === "kids")?.eq.class_id).toBe(cls)
    await expect(ClassHubPostsService.create(post)).resolves.toMatchObject({ tagged_kid_ids: [kid] })
    await expect(ClassHubPostsService.create({ ...post, tagged_kid_ids: [kid, parent] })).rejects.toThrow(ConsentConflict)
    expect(updateClassHubPostSchema.safeParse({ body: "edited", tagged_kid_ids: ["bad"] }).success).toBe(false)
  })

  it.each(["denied", "withdrawn"])("blocks %s tags on create and edit, redacts old tags", async status => {
    data.current_kid_consents = [{ ...grant, status }]
    await expect(ClassHubPostsService.create(post)).rejects.toThrow(ConsentConflict)
    await expect(ClassHubPostsService.update("post", tenant, cls, "staff", post)).rejects.toThrow(ConsentConflict)
    expect((await ClassHubPostsService.getByClassId(tenant, cls))[0].tagged_kid_ids).toEqual([])
    expect(h.db.queries.some(q => q.op !== "select")).toBe(false)
  })

  it("events can omit a requirement or request a known purpose", () => {
    const event = { tenant_id: tenant, class_id: cls, title: "Walk", starts_at: "2027-01-02" }
    expect(createClassEventSchema.parse(event).requires_consent_purpose).toBeNull()
    expect(createClassEventSchema.safeParse({ ...event, requires_consent_purpose: "outings_local" }).success).toBe(true)
    expect(createClassEventSchema.safeParse({ ...event, requires_consent_purpose: "unknown" }).success).toBe(false)
  })

  it("shares only the granting guardian's details, respecting family access and changes in custody", async () => {
    const contacts = (allow = true) => ConsentService.contacts(tenant, cls, async () => allow)
    expect(await contacts()).toEqual([])
    data.current_kid_consents = [{ ...grant, purpose_key: "share_contacts_with_parents" }]
    data.parents = [guardian, { ...guardian, id: other, email: "private@example.test" }]
    expect(await contacts()).toEqual([{ name: "Alex G", email: guardian.email, phone: guardian.phone_number }])
    expect(await contacts(false)).toEqual([])
    data.parents = [{ ...guardian, has_legal_custody: false }]
    expect(await contacts()).toEqual([])
    data.parents = [{ ...guardian, family_id: "moved" }]
    expect(await contacts()).toEqual([])
    data.parents = [guardian]
    data.current_kid_consents = [{ ...grant, status: "withdrawn", purpose_key: "share_contacts_with_parents" }]
    expect(await contacts()).toEqual([])
  })
})

describe("guardian collection", () => {
  it("issues a child-specific link only for a guardian and persists just the token hash", async () => {
    data.tenant_settings = { value: { ttl_hours: 12 } }
    const result = await ConsentService.staffAction(tenant, child, { action: "link", parent_id: parent })
    if (!result.path) throw new Error("No link issued")
    const record = h.db.queries.find(q => q.table === "parent_action_tokens" && q.op === "insert")!
    expect(record.payload).toEqual([expect.objectContaining({
      purpose: "consent", entity_type: "kid", entity_id: kid, tenant_id: tenant, parent_id: parent,
      token_hash: hashToken(result.path.slice(3)),
    })])
    expect(JSON.stringify(record.payload)).not.toContain(result.path.slice(3))
    data.parents = [{ ...guardian, has_legal_custody: false }]
    await expect(ConsentService.staffAction(tenant, child, { action: "link", parent_id: parent })).rejects.toThrow(ConsentConflict)
    expect(h.db.queries.filter(q => q.op === "insert")).toHaveLength(1)
  })

  it("appends a paper decision with its evidence and refuses an unrelated guardian", async () => {
    const body = { action: "paper", language: "it", parent_id: parent, document_id: other, decisions: [photo] }
    expect(staffConsentSchema.safeParse({ ...body, method: "contract" }).success).toBe(false)
    await ConsentService.staffAction(tenant, child, body)
    expect(h.db.queries.find(q => q.op === "insert")?.payload).toEqual([
      { ...grant, method: "paper", tenant_id: tenant, language: "it", document_id: other },
    ])
    await expect(ConsentService.staffAction(tenant, child, { ...body, parent_id: other })).rejects.toThrow(ConsentConflict)
  })

  it("binds the submitted choices to the token and calls one transaction with its hash only", async () => {
    expect((await request(choices)).status).toBe(200)
    expect(h.rpc).toHaveBeenCalledWith("record_parent_consents", expect.objectContaining({
      p_token_hash: hashToken(token), p_tenant_id: tenant, p_kid_id: kid, p_language: "fr", p_signed_name: null, p_decisions: [photo],
    }))
    expect(JSON.stringify(h.rpc.mock.calls)).not.toContain(token)
    expect(h.log).toHaveBeenCalledWith({ actor: "guardian", tenant_id: tenant }, "added", "Child consent", undefined, { id: kid })
    h.rpc.mockResolvedValueOnce({ data: false, error: null })
    expect((await request(choices)).status).toBe(410)
    expect(h.log).toHaveBeenCalledTimes(1)
  })

  it("does not consume stale, tampered, wrong-purpose, used or expired links", async () => {
    expect((await request({ ...choices, parent_id: other })).status).toBe(400)
    expect((await request({ ...choices, decisions: [{ ...photo, purpose_version: 2 }] })).status).toBe(409)
    for (const patch of [{ used_at: "yesterday" }, { expires_at: "2001-01-01" }, { purpose: "contract_sign" }, { entity_type: "family" }]) {
      data.parent_action_tokens = { ...link, ...patch }
      expect((await request(choices)).status).toBe(410)
    }
    data.parent_action_tokens = link
    data.parents = [{ ...guardian, is_active: false }]
    expect((await request(choices)).status).toBe(410)
    expect(h.rpc).not.toHaveBeenCalled()
  })
})
