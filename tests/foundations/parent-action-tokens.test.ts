import { describe, it, expect, vi, beforeEach } from "vitest"
import { createHash } from "node:crypto"
import { ZodError } from "zod"
import { fakeSupabase } from "../security/fake-supabase"

const T1 = "11111111-1111-4111-8111-111111111111"
const T2 = "22222222-2222-4222-8222-222222222222"
const PARENT = "44444444-4444-4444-8444-444444444444"
const OTHER_PARENT = "55555555-5555-4555-8555-555555555555"
const CONTRACT = "66666666-6666-4666-8666-666666666666"
const NOW = new Date("2026-12-20T10:00:00.000Z")
const HOUR = 3_600_000

type Row = Record<string, unknown> & { token_hash: string; used_at: string | null; expires_at: string }
const h = vi.hoisted(() => ({
  rows: [] as Row[],
  lookups: 0,
  settings: {} as Record<string, unknown>,
  db: null as unknown as ReturnType<typeof import("../security/fake-supabase").fakeSupabase>,
}))

vi.mock("@/lib/supabase-admin", () => ({ get supabaseAdmin() { return h.db } }))
vi.mock("@/app/api/modules/tenant_settings/tenant_settings.repository", () => ({
  TenantSettingsRepository: {
    async findOne(tenantId: string, key: string) {
      const v = h.settings[`${tenantId}:${key}`]
      return v === undefined ? null : { id: "s", tenant_id: tenantId, key, value: v, updated_by: null, updated_at: "x" }
    },
  },
}))
vi.mock("@/app/api/modules/parent_action_tokens/parent_action_tokens.repository", async (orig) => {
  const real = await orig<typeof import("@/app/api/modules/parent_action_tokens/parent_action_tokens.repository")>()
  // Without token_hash, as the real repository returns rows.
  const pub = (r: Row) => { const rest: Record<string, unknown> = structuredClone(r); delete rest.token_hash; return rest }
  return {
    ParentActionTokensRepository: {
      real: real.ParentActionTokensRepository,
      async insert(row: Row) {
        const full: Row = { id: `t${h.rows.length + 1}`, used_ip: null, used_user_agent: null, created_at: NOW.toISOString(), ...row, used_at: null }
        h.rows.push(full)
        return pub(full)
      },
      async findByHash(hash: string) {
        h.lookups++
        const r = h.rows.find((x) => x.token_hash === hash)
        return r ? pub(r) : null
      },
      // Same condition as the SQL: unused and not expired, checked and set in one step.
      async markUsed(hash: string, nowIso: string, ip: string | null, ua: string | null) {
        const r = h.rows.find((x) => x.token_hash === hash && x.used_at === null && x.expires_at > nowIso)
        if (!r) return null
        Object.assign(r, { used_at: nowIso, used_ip: ip, used_user_agent: ua })
        return pub(r)
      },
      async parentInTenant(tenantId: string, parentId: string) { return tenantId === T1 && parentId === PARENT },
    },
  }
})

import { ParentActionTokensService, ParentNotFoundError, hashToken } from "@/app/api/modules/parent_action_tokens/parent_action_tokens.service"
import { ParentActionTokensRepository } from "@/app/api/modules/parent_action_tokens/parent_action_tokens.repository"

const issueInput = { tenantId: T1, parentId: PARENT, purpose: "contract_sign" as const, entityType: "contract", entityId: CONTRACT }
const at = (ms: number) => new Date(NOW.getTime() + ms)

beforeEach(() => {
  h.rows = []
  h.lookups = 0
  h.settings = {}
  h.db = fakeSupabase(() => ({ data: null, error: null }))
})

describe("issue", () => {
  it("returns a random 256-bit token once and stores only its SHA-256 hash", async () => {
    const issued = await ParentActionTokensService.issue(issueInput, NOW)
    expect(issued.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(issued.path).toBe(`/p/${issued.token}`)
    expect(h.rows).toHaveLength(1)
    const stored = h.rows[0]
    expect(stored.token_hash).toBe(createHash("sha256").update(issued.token).digest("hex"))
    expect(JSON.stringify(stored)).not.toContain(issued.token)
    expect(stored).toMatchObject({ tenant_id: T1, parent_id: PARENT, purpose: "contract_sign", entity_type: "contract", entity_id: CONTRACT })
  })
  it("gives every link a different token", async () => {
    const a = await ParentActionTokensService.issue(issueInput, NOW)
    const b = await ParentActionTokensService.issue(issueInput, NOW)
    expect(a.token).not.toBe(b.token)
  })
  it("expires after the tenant's parent_links.ttl_hours (default 72h), or an explicit ttlHours", async () => {
    expect((await ParentActionTokensService.issue(issueInput, NOW)).expiresAt).toBe(at(72 * HOUR).toISOString())
    h.settings[`${T1}:parent_links`] = { ttl_hours: 24 }
    expect((await ParentActionTokensService.issue(issueInput, NOW)).expiresAt).toBe(at(24 * HOUR).toISOString())
    expect((await ParentActionTokensService.issue({ ...issueInput, ttlHours: 2 }, NOW)).expiresAt).toBe(at(2 * HOUR).toISOString())
  })
  it("refuses a parent from another tenant", async () => {
    await expect(ParentActionTokensService.issue({ ...issueInput, tenantId: T2 }, NOW)).rejects.toBeInstanceOf(ParentNotFoundError)
    await expect(ParentActionTokensService.issue({ ...issueInput, parentId: OTHER_PARENT }, NOW)).rejects.toBeInstanceOf(ParentNotFoundError)
    expect(h.rows).toEqual([])
  })
  it("refuses an unknown purpose", async () => {
    await expect(ParentActionTokensService.issue({ ...issueInput, purpose: "pay_invoice" as never }, NOW)).rejects.toBeInstanceOf(ZodError)
  })
})

describe("verify (read-only)", () => {
  it("is valid before expiry and does not use the token up", async () => {
    const { token } = await ParentActionTokensService.issue(issueInput, NOW)
    expect((await ParentActionTokensService.verify(token, at(HOUR))).status).toBe("valid")
    expect((await ParentActionTokensService.verify(token, at(HOUR))).status).toBe("valid")
    expect(h.rows[0].used_at).toBeNull()
  })
  it("is expired at and after expires_at", async () => {
    const { token } = await ParentActionTokensService.issue(issueInput, NOW)
    expect((await ParentActionTokensService.verify(token, at(72 * HOUR))).status).toBe("expired")
  })
  it("is invalid for an unknown token, and malformed tokens never reach the database", async () => {
    expect((await ParentActionTokensService.verify("A".repeat(43), NOW)).status).toBe("invalid")
    expect(h.lookups).toBe(1)
    for (const bad of ["", "short", "A".repeat(44), "A".repeat(42) + "=", "../../etc/passwd"]) {
      expect((await ParentActionTokensService.verify(bad, NOW)).status).toBe("invalid")
    }
    expect(h.lookups).toBe(1)
  })
  it("never returns the hash", async () => {
    const { token } = await ParentActionTokensService.issue(issueInput, NOW)
    const res = await ParentActionTokensService.verify(token, NOW)
    expect(res.status === "valid" && res.record).not.toHaveProperty("token_hash")
  })
})

describe("consume (single use)", () => {
  it("uses the token once and records when, IP and user agent", async () => {
    const { token } = await ParentActionTokensService.issue(issueInput, NOW)
    const res = await ParentActionTokensService.consume(token, { ip: "203.0.113.7", userAgent: "Mozilla/5.0" }, at(HOUR))
    expect(res.status).toBe("consumed")
    expect(h.rows[0]).toMatchObject({ used_at: at(HOUR).toISOString(), used_ip: "203.0.113.7", used_user_agent: "Mozilla/5.0" })
  })
  it("a second use is refused as 'used', and verify then says 'used'", async () => {
    const { token } = await ParentActionTokensService.issue(issueInput, NOW)
    await ParentActionTokensService.consume(token, {}, at(HOUR))
    expect((await ParentActionTokensService.consume(token, {}, at(2 * HOUR))).status).toBe("used")
    expect((await ParentActionTokensService.verify(token, at(2 * HOUR))).status).toBe("used")
    expect(h.rows[0].used_at).toBe(at(HOUR).toISOString())
  })
  it("only one of two simultaneous uses succeeds", async () => {
    const { token } = await ParentActionTokensService.issue(issueInput, NOW)
    const results = await Promise.all([
      ParentActionTokensService.consume(token, {}, at(HOUR)),
      ParentActionTokensService.consume(token, {}, at(HOUR)),
    ])
    expect(results.map((r) => r.status).sort()).toEqual(["consumed", "used"])
  })
  it("an expired token is refused and stays unused", async () => {
    const { token } = await ParentActionTokensService.issue(issueInput, NOW)
    expect((await ParentActionTokensService.consume(token, {}, at(73 * HOUR))).status).toBe("expired")
    expect(h.rows[0].used_at).toBeNull()
  })
  it("an unknown or malformed token is invalid", async () => {
    expect((await ParentActionTokensService.consume("A".repeat(43), {}, NOW)).status).toBe("invalid")
    expect((await ParentActionTokensService.consume("nope", {}, NOW)).status).toBe("invalid")
  })
  it("trims an overlong user agent", async () => {
    const { token } = await ParentActionTokensService.issue(issueInput, NOW)
    await ParentActionTokensService.consume(token, { userAgent: "x".repeat(1000) }, at(HOUR))
    expect((h.rows[0].used_user_agent as string).length).toBe(400)
  })
})

describe("repository: the single-use condition is in the UPDATE itself", () => {
  const real = () => (ParentActionTokensRepository as unknown as { real: typeof ParentActionTokensRepository }).real
  it("markUsed updates only an unused, unexpired row with that hash", async () => {
    await real().markUsed("abc", NOW.toISOString(), "ip", "ua")
    const q = h.db.queries[0]
    expect(q).toMatchObject({ table: "parent_action_tokens", op: "update", eq: { token_hash: "abc" }, is: { used_at: null }, gt: { expires_at: NOW.toISOString() } })
    expect(q.payload).toEqual({ used_at: NOW.toISOString(), used_ip: "ip", used_user_agent: "ua" })
  })
  it("never selects token_hash back", async () => {
    await real().findByHash("abc")
    expect(h.db.queries[0].columns).not.toMatch(/token_hash/)
  })
  it("hashToken is SHA-256 hex", () => {
    expect(hashToken("x")).toBe(createHash("sha256").update("x").digest("hex"))
  })
})
