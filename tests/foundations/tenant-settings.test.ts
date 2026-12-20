import { describe, it, expect, vi, beforeEach } from "vitest"
import { DEFAULT_PURPOSES } from "@/lib/consent"
import { ZodError } from "zod"
import { fakeSupabase } from "../security/fake-supabase"

const T1 = "11111111-1111-4111-8111-111111111111"
const T2 = "22222222-2222-4222-8222-222222222222"
const ME = "33333333-3333-4333-8333-333333333333"

type Row = { id: string; tenant_id: string; key: string; value: unknown; updated_by: string | null; updated_at: string }
const h = vi.hoisted(() => ({
  rows: [] as Row[],
  upserts: [] as unknown[],
  db: null as unknown as ReturnType<typeof import("../security/fake-supabase").fakeSupabase>,
}))

vi.mock("@/lib/supabase-admin", () => ({ get supabaseAdmin() { return h.db } }))
vi.mock("@/app/api/modules/tenant_settings/tenant_settings.repository", async (orig) => {
  const real = await orig<typeof import("@/app/api/modules/tenant_settings/tenant_settings.repository")>()
  return {
    // In-memory store, so the service is tested against real read/write behaviour.
    TenantSettingsRepository: {
      real: real.TenantSettingsRepository,
      async findOne(tenantId: string, key: string) { return h.rows.find((r) => r.tenant_id === tenantId && r.key === key) ?? null },
      async findAll(tenantId: string) { return h.rows.filter((r) => r.tenant_id === tenantId) },
      async upsert(row: { tenant_id: string; key: string; value: unknown; updated_by: string | null }) {
        h.upserts.push(row)
        const existing = h.rows.find((r) => r.tenant_id === row.tenant_id && r.key === row.key)
        if (existing) Object.assign(existing, row)
        else h.rows.push({ id: `s${h.rows.length + 1}`, updated_at: "now", ...row })
        return h.rows.find((r) => r.tenant_id === row.tenant_id && r.key === row.key)!
      },
    },
  }
})

import { TenantSettingsService } from "@/app/api/modules/tenant_settings/tenant_settings.service"
import { TENANT_SETTINGS } from "@/app/api/modules/tenant_settings/tenant_settings.validation"
import { TenantSettingsRepository } from "@/app/api/modules/tenant_settings/tenant_settings.repository"
import { DEFAULT_RATIO_RULES } from "@/lib/ratio-engine"
import { DEFAULT_COMPLIANCE_RULES } from "@/lib/staff-compliance"
import { DEFAULT_BILLING_RULES, DEFAULT_BILLING_SETTINGS, DEFAULT_DUNNING } from "@/lib/billing/settings"

beforeEach(() => {
  h.rows = []
  h.upserts = []
  h.db = fakeSupabase(() => ({ data: null, error: null }))
})

describe("TenantSettingsService.get", () => {
  it("returns the default from code when the tenant has no row", async () => {
    expect(await TenantSettingsService.get(T1, "parent_links")).toEqual({ ttl_hours: 72 })
    expect(await TenantSettingsService.get(T1, "notifications")).toEqual({ email_enabled: false })
  })
  it("returns a copy of the default, so callers can't change it for everyone", async () => {
    const v = await TenantSettingsService.get(T1, "parent_links")
    v.ttl_hours = 1
    expect(TENANT_SETTINGS.parent_links.default.ttl_hours).toBe(72)
    expect(await TenantSettingsService.get(T1, "parent_links")).toEqual({ ttl_hours: 72 })
  })
  it("returns the stored value, scoped to the tenant", async () => {
    h.rows.push({ id: "s1", tenant_id: T2, key: "parent_links", value: { ttl_hours: 24 }, updated_by: null, updated_at: "x" })
    expect(await TenantSettingsService.get(T2, "parent_links")).toEqual({ ttl_hours: 24 })
    expect(await TenantSettingsService.get(T1, "parent_links")).toEqual({ ttl_hours: 72 })
  })
  it("falls back to the default when a stored value no longer matches the schema", async () => {
    h.rows.push({ id: "s1", tenant_id: T1, key: "parent_links", value: { ttl_hours: "soon" }, updated_by: null, updated_at: "x" })
    expect(await TenantSettingsService.get(T1, "parent_links")).toEqual({ ttl_hours: 72 })
  })
  it("rejects an unknown key", async () => {
    await expect(TenantSettingsService.get(T1, "nope" as "parent_links")).rejects.toBeInstanceOf(ZodError)
  })
})

describe("TenantSettingsService.getAll", () => {
  it("fills in defaults and ignores rows for unknown keys", async () => {
    h.rows.push(
      { id: "s1", tenant_id: T1, key: "notifications", value: { email_enabled: true }, updated_by: null, updated_at: "x" },
      { id: "s2", tenant_id: T1, key: "retired_key", value: 1, updated_by: null, updated_at: "x" },
    )
    expect(await TenantSettingsService.getAll(T1)).toEqual({
      "consent.purposes": DEFAULT_PURPOSES,
      parent_links: { ttl_hours: 72 },
      notifications: { email_enabled: true },
      i18n: { default_language: "de" },
      "enrollment.priority_weights": { sibling_enrolled: 30, employer_partner: 20, per_month_waiting: 2, max_waiting_months: 24, per_10_percent_care: 1 },
      "booking.day_units": { full: 1, half_am: 0.5, half_pm: 0.5, full_week_units: 5 },
      "ratio.rules": DEFAULT_RATIO_RULES,
      "compliance.rules": DEFAULT_COMPLIANCE_RULES,
      billing: DEFAULT_BILLING_SETTINGS,
      "billing.rules": DEFAULT_BILLING_RULES,
      "billing.dunning": DEFAULT_DUNNING,
      "child_protection.leads": { user_ids: [] },
      "child_protection.kesb_contacts": { contacts: [] },
    })
  })
})

describe("TenantSettingsService.set", () => {
  it("validates, stores the whole value with who changed it, and reads back", async () => {
    await TenantSettingsService.set(T1, "parent_links", { ttl_hours: 48 }, ME)
    expect(h.upserts).toEqual([{ tenant_id: T1, key: "parent_links", value: { ttl_hours: 48 }, updated_by: ME }])
    expect(await TenantSettingsService.get(T1, "parent_links")).toEqual({ ttl_hours: 48 })
  })
  it("rejects values that don't match the key's schema and writes nothing", async () => {
    await expect(TenantSettingsService.set(T1, "parent_links", { ttl_hours: 0 }, ME)).rejects.toBeInstanceOf(ZodError)
    await expect(TenantSettingsService.set(T1, "parent_links", { ttl_hours: 24, extra: 1 } as never, ME)).rejects.toBeInstanceOf(ZodError)
    await expect(TenantSettingsService.set(T1, "notifications", { email_enabled: "yes" } as never, ME)).rejects.toBeInstanceOf(ZodError)
    expect(h.upserts).toEqual([])
  })
})

describe("TenantSettingsRepository (queries)", () => {
  const real = () => (TenantSettingsRepository as unknown as { real: typeof TenantSettingsRepository }).real
  it("reads one key scoped by tenant", async () => {
    await real().findOne(T1, "parent_links")
    expect(h.db.queries[0]).toMatchObject({ table: "tenant_settings", op: "select", eq: { tenant_id: T1, key: "parent_links" } })
  })
  it("upserts on (tenant_id, key)", async () => {
    h.db = fakeSupabase(() => ({ data: { id: "s1" }, error: null }))
    await real().upsert({ tenant_id: T1, key: "parent_links", value: { ttl_hours: 5 }, updated_by: ME })
    expect(h.db.queries[0]).toMatchObject({ table: "tenant_settings", op: "upsert", options: { onConflict: "tenant_id,key" } })
    expect(h.db.queries[0].payload).toMatchObject({ tenant_id: T1, key: "parent_links", value: { ttl_hours: 5 }, updated_by: ME })
  })
})
