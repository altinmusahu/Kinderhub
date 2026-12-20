import { supabaseAdmin } from "@/lib/supabase-admin"
import type { ConcernStatus } from "@/lib/child-protection"
import type { Concern, ConcernEntryRow, StoredAttachment } from "./child_protection.types"

// Restricted tables (concerns, concern_entries) and the private bucket "child-protection".
// Every query is scoped by tenant_id. Only ChildProtectionService calls this, after its access
// check; nothing else in the app reads these tables (search, exports, AI, documents never do).

export const CHILD_PROTECTION_BUCKET = "child-protection"

const CONCERN_COLUMNS = "id, tenant_id, kid_id, observed_at, observed_by, category, description, child_statements, actions_taken, status, kesb_reported_at, kesb_reference, closed_reason, created_at, updated_at"
const ENTRY_COLUMNS = "id, tenant_id, concern_id, entry_type, occurred_at, author_id, body, participants, decision, from_status, to_status, attachments, created_at"

export type KidRow = { id: string; firstname: string; lastname: string; class_id: string | null; status: string | null }

export const ChildProtectionRepository = {
  // ── concerns ───────────────────────────────────────────────────────────────────────────────
  async insertConcern(row: Omit<Concern, "created_at" | "updated_at" | "kesb_reported_at" | "kesb_reference" | "closed_reason">): Promise<Concern> {
    const { data, error } = await supabaseAdmin.from("concerns").insert([row]).select(CONCERN_COLUMNS).single()
    if (error) throw new Error(error.message)
    return data as Concern
  },

  async concern(tenantId: string, id: string): Promise<Concern | null> {
    const { data, error } = await supabaseAdmin.from("concerns").select(CONCERN_COLUMNS)
      .eq("tenant_id", tenantId).eq("id", id).maybeSingle()
    if (error) throw new Error(error.message)
    return (data as Concern | null) ?? null
  },

  async concerns(tenantId: string, status?: ConcernStatus): Promise<Concern[]> {
    const query = supabaseAdmin.from("concerns").select(CONCERN_COLUMNS).eq("tenant_id", tenantId)
    if (status) query.eq("status", status)
    const { data, error } = await query.order("observed_at", { ascending: false }).limit(1000)
    if (error) throw new Error(error.message)
    return (data ?? []) as Concern[]
  },

  /** Status / KESB / closing fields only; the facts are immutable (DB trigger concerns_guard). */
  async updateConcern(tenantId: string, id: string, patch: Partial<Pick<Concern, "status" | "kesb_reported_at" | "kesb_reference" | "closed_reason">>): Promise<Concern> {
    const { data, error } = await supabaseAdmin.from("concerns").update(patch)
      .eq("tenant_id", tenantId).eq("id", id).select(CONCERN_COLUMNS).single()
    if (error) throw new Error(error.message)
    return data as Concern
  },

  // ── entries (append-only) ──────────────────────────────────────────────────────────────────
  async insertEntry(row: Omit<ConcernEntryRow, "created_at">): Promise<ConcernEntryRow> {
    const { data, error } = await supabaseAdmin.from("concern_entries").insert([row]).select(ENTRY_COLUMNS).single()
    if (error) throw new Error(error.message)
    return data as ConcernEntryRow
  },

  async entries(tenantId: string, concernId: string): Promise<ConcernEntryRow[]> {
    const { data, error } = await supabaseAdmin.from("concern_entries").select(ENTRY_COLUMNS)
      .eq("tenant_id", tenantId).eq("concern_id", concernId).order("created_at", { ascending: true })
    if (error) throw new Error(error.message)
    return ((data ?? []) as ConcernEntryRow[]).map((e) => ({ ...e, attachments: Array.isArray(e.attachments) ? e.attachments : [] }))
  },

  async entry(tenantId: string, concernId: string, entryId: string): Promise<ConcernEntryRow | null> {
    const { data, error } = await supabaseAdmin.from("concern_entries").select(ENTRY_COLUMNS)
      .eq("tenant_id", tenantId).eq("concern_id", concernId).eq("id", entryId).maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) return null
    const e = data as ConcernEntryRow
    return { ...e, attachments: Array.isArray(e.attachments) ? e.attachments : [] }
  },

  // ── people, children, places ───────────────────────────────────────────────────────────────
  async kid(tenantId: string, kidId: string): Promise<KidRow | null> {
    const { data, error } = await supabaseAdmin.from("kids").select("id, firstname, lastname, class_id, status")
      .eq("tenant_id", tenantId).eq("id", kidId).maybeSingle()
    if (error) throw new Error(error.message)
    return (data as KidRow | null) ?? null
  },

  async kids(tenantId: string, ids?: string[]): Promise<KidRow[]> {
    if (ids && ids.length === 0) return []
    const query = supabaseAdmin.from("kids").select("id, firstname, lastname, class_id, status").eq("tenant_id", tenantId)
    if (ids) query.in("id", ids)
    const { data, error } = await query
    if (error) throw new Error(error.message)
    return (data ?? []) as KidRow[]
  },

  async classes(tenantId: string): Promise<{ id: string; name: string; location_id: string | null }[]> {
    const { data, error } = await supabaseAdmin.from("classes").select("id, name, location_id").eq("tenant_id", tenantId)
    if (error) throw new Error(error.message)
    return (data ?? []) as { id: string; name: string; location_id: string | null }[]
  },

  async locations(tenantId: string): Promise<{ id: string; name: string }[]> {
    const { data, error } = await supabaseAdmin.from("locations").select("id, name").eq("tenant_id", tenantId)
    if (error) throw new Error(error.message)
    return (data ?? []) as { id: string; name: string }[]
  },

  /** Active staff of the tenant (id + name). With ids, only those. */
  async activeUsers(tenantId: string, ids?: string[]): Promise<{ id: string; name: string }[]> {
    if (ids && ids.length === 0) return []
    const query = supabaseAdmin.from("users").select("id, name, lastname, is_active").eq("tenant_id", tenantId)
    if (ids) query.in("id", ids)
    const { data, error } = await query
    if (error) throw new Error(error.message)
    return ((data ?? []) as { id: string; name: string; lastname: string; is_active: boolean | null }[])
      .filter((u) => u.is_active !== false)
      .map((u) => ({ id: u.id, name: `${u.name} ${u.lastname}`.trim() }))
  },

  /** Names of any users (active or not), for authors and observers. */
  async userNames(tenantId: string, ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)]
    if (unique.length === 0) return new Map()
    const { data, error } = await supabaseAdmin.from("users").select("id, name, lastname").eq("tenant_id", tenantId).in("id", unique)
    if (error) throw new Error(error.message)
    return new Map(((data ?? []) as { id: string; name: string; lastname: string }[]).map((u) => [u.id, `${u.name} ${u.lastname}`.trim()]))
  },

  /** The tenant's Owner role(s): owners are always notified. */
  async ownerRoleIds(tenantId: string): Promise<string[]> {
    const { data, error } = await supabaseAdmin.from("roles").select("id, is_owner_role").eq("tenant_id", tenantId)
    if (error) throw new Error(error.message)
    return ((data ?? []) as { id: string; is_owner_role: boolean | null }[]).filter((r) => r.is_owner_role === true).map((r) => r.id)
  },

  // ── private bucket ─────────────────────────────────────────────────────────────────────────
  async upload(path: string, bytes: Uint8Array, contentType: string): Promise<void> {
    const { error } = await supabaseAdmin.storage.from(CHILD_PROTECTION_BUCKET).upload(path, bytes, { contentType, upsert: false })
    if (error) throw new Error(error.message)
  },

  async removeFiles(paths: string[]): Promise<void> {
    if (paths.length === 0) return
    await supabaseAdmin.storage.from(CHILD_PROTECTION_BUCKET).remove(paths)
  },

  /** A signed URL valid for 60 seconds. */
  async signedUrl(path: string): Promise<string | null> {
    const { data, error } = await supabaseAdmin.storage.from(CHILD_PROTECTION_BUCKET).createSignedUrl(path, 60)
    if (error) return null
    return data.signedUrl
  },
}

export type { StoredAttachment }
