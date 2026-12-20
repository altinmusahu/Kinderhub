import { supabaseAdmin } from "@/lib/supabase-admin"
import type { StaffComplianceItem } from "./staff_compliance.types"

// Every query is scoped by tenant_id. Rows are sensitive (staff_checks, D6): the service logs each
// access in sensitive_data_access_log before returning anything.

const BUCKET = "documents"
const SIGNED_URL_TTL = 60 * 60
const ITEM_COLUMNS = "id, tenant_id, user_id, type, title, issued_on, expires_on, verified_by, verified_at, result, notes, created_at, updated_at"
const ENTITY = "staff_compliance"

export type StaffMember = { id: string; name: string; is_active: boolean; role_id: string | null; role_name: string | null }
type UserRow = { id: string; name: string | null; lastname: string | null; is_active: boolean | null; role_id: string | null; roles: { name: string } | { name: string }[] | null }

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v)
const toMember = (u: UserRow): StaffMember => ({
  id: u.id,
  name: `${u.name ?? ""} ${u.lastname ?? ""}`.trim() || "Unnamed",
  is_active: u.is_active !== false,
  role_id: u.role_id,
  role_name: one(u.roles)?.name ?? null,
})

export const StaffComplianceRepository = {
  async staffMember(tenantId: string, userId: string): Promise<StaffMember | null> {
    const { data, error } = await supabaseAdmin
      .from("users").select("id, name, lastname, is_active, role_id, roles ( name )")
      .eq("tenant_id", tenantId).eq("id", userId).maybeSingle()
    if (error) throw new Error(error.message)
    return data ? toMember(data as UserRow) : null
  },

  /** Active staff of the tenant. */
  async activeStaff(tenantId: string): Promise<StaffMember[]> {
    const { data, error } = await supabaseAdmin
      .from("users").select("id, name, lastname, is_active, role_id, roles ( name )")
      .eq("tenant_id", tenantId).order("name")
    if (error) throw new Error(error.message)
    return ((data ?? []) as UserRow[]).map(toMember).filter((u) => u.is_active)
  },

  async userNames(tenantId: string, ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map()
    const { data, error } = await supabaseAdmin.from("users").select("id, name, lastname").eq("tenant_id", tenantId).in("id", ids)
    if (error) throw new Error(error.message)
    return new Map((data ?? []).map((u) => [u.id as string, `${u.name ?? ""} ${u.lastname ?? ""}`.trim()]))
  },

  async items(tenantId: string, userId?: string): Promise<StaffComplianceItem[]> {
    let q = supabaseAdmin.from("staff_compliance_items").select(ITEM_COLUMNS).eq("tenant_id", tenantId)
    if (userId) q = q.eq("user_id", userId)
    const { data, error } = await q.order("issued_on", { ascending: false })
    if (error) throw new Error(error.message)
    return (data ?? []) as StaffComplianceItem[]
  },

  async item(tenantId: string, id: string): Promise<StaffComplianceItem | null> {
    const { data, error } = await supabaseAdmin.from("staff_compliance_items").select(ITEM_COLUMNS).eq("tenant_id", tenantId).eq("id", id).maybeSingle()
    if (error) throw new Error(error.message)
    return (data as StaffComplianceItem | null) ?? null
  },

  async insert(row: Omit<StaffComplianceItem, "id" | "created_at" | "updated_at">): Promise<StaffComplianceItem> {
    const { data, error } = await supabaseAdmin.from("staff_compliance_items").insert([row]).select(ITEM_COLUMNS).single()
    if (error) throw new Error(error.message)
    return data as StaffComplianceItem
  },

  async update(tenantId: string, id: string, patch: Partial<StaffComplianceItem>): Promise<StaffComplianceItem> {
    const { data, error } = await supabaseAdmin
      .from("staff_compliance_items").update({ ...patch, updated_at: new Date().toISOString() })
      .eq("tenant_id", tenantId).eq("id", id).select(ITEM_COLUMNS).single()
    if (error) throw new Error(error.message)
    return data as StaffComplianceItem
  },

  async delete(tenantId: string, id: string): Promise<void> {
    const { error } = await supabaseAdmin.from("staff_compliance_items").delete().eq("tenant_id", tenantId).eq("id", id)
    if (error) throw new Error(error.message)
  },

  /** First work_tracking start date per user, and the current position. */
  async employment(tenantId: string): Promise<Map<string, { first_start: string; position_name: string | null }>> {
    const { data, error } = await supabaseAdmin
      .from("work_tracking").select("user_id, start_date, end_date, position_name").eq("tenant_id", tenantId)
    if (error) throw new Error(error.message)
    const out = new Map<string, { first_start: string; position_name: string | null; current: boolean }>()
    for (const r of (data ?? []) as { user_id: string; start_date: string | null; end_date: string | null; position_name: string | null }[]) {
      if (!r.start_date) continue
      const cur = out.get(r.user_id)
      const isCurrent = r.end_date === null
      if (!cur) { out.set(r.user_id, { first_start: r.start_date, position_name: r.position_name, current: isCurrent }); continue }
      if (r.start_date < cur.first_start) cur.first_start = r.start_date
      if (isCurrent && !cur.current) { cur.position_name = r.position_name; cur.current = true }
    }
    return new Map([...out].map(([k, v]) => [k, { first_start: v.first_start, position_name: v.position_name }]))
  },

  async roles(tenantId: string): Promise<{ id: string; name: string }[]> {
    const { data, error } = await supabaseAdmin.from("roles").select("id, name").eq("tenant_id", tenantId).order("name")
    if (error) throw new Error(error.message)
    return data ?? []
  },

  /** Roles that can see staff checks: the managers' digest goes to them. */
  async digestRoles(tenantId: string): Promise<string[]> {
    const { data, error } = await supabaseAdmin
      .from("role_permissions").select("role_id, level")
      .eq("tenant_id", tenantId).eq("resource", "staff_checks").in("level", ["view", "edit", "full"])
    if (error) throw new Error(error.message)
    return [...new Set((data ?? []).map((r) => r.role_id as string))]
  },

  async tenantIds(): Promise<string[]> {
    const { data, error } = await supabaseAdmin.from("tenants").select("id")
    if (error) throw new Error(error.message)
    return (data ?? []).map((t) => t.id as string)
  },

  // Files: documents rows with entity_type 'staff_compliance' and NO user subject, so they never
  // show in the staff Documents tab or the documents page (they follow staff_checks access).
  files: {
    async list(tenantId: string, itemIds: string[]): Promise<{ id: string; entity_id: string; file_url: string; created_at: string }[]> {
      if (!itemIds.length) return []
      const { data, error } = await supabaseAdmin
        .from("documents").select("id, entity_id, file_url, created_at")
        .eq("tenant_id", tenantId).eq("entity_type", ENTITY).in("entity_id", itemIds)
        .order("created_at", { ascending: true })
      if (error) throw new Error(error.message)
      return (data ?? []) as { id: string; entity_id: string; file_url: string; created_at: string }[]
    },
    async find(tenantId: string, itemId: string, documentId: string): Promise<{ id: string; file_url: string } | null> {
      const { data, error } = await supabaseAdmin
        .from("documents").select("id, file_url")
        .eq("tenant_id", tenantId).eq("entity_type", ENTITY).eq("entity_id", itemId).eq("id", documentId).maybeSingle()
      if (error) throw new Error(error.message)
      return data
    },
    async upload(path: string, file: File): Promise<void> {
      const { error } = await supabaseAdmin.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false })
      if (error) throw new Error(error.message)
    },
    async insert(tenantId: string, itemId: string, path: string): Promise<{ id: string; file_url: string; created_at: string }> {
      const { data, error } = await supabaseAdmin
        .from("documents")
        .insert([{ tenant_id: tenantId, file_url: path, entity_type: ENTITY, entity_id: itemId,
          kid_id: null, user_id: null, family_id: null, parent_id: null, class_id: null, category: null }])
        .select("id, file_url, created_at").single()
      if (error) throw new Error(error.message)
      return data
    },
    async remove(tenantId: string, documentIds: string[], paths: string[]): Promise<void> {
      if (!documentIds.length) return
      const { error } = await supabaseAdmin.from("documents").delete().eq("tenant_id", tenantId).eq("entity_type", ENTITY).in("id", documentIds)
      if (error) throw new Error(error.message)
      if (paths.length) await supabaseAdmin.storage.from(BUCKET).remove(paths)
    },
    async removeFile(path: string): Promise<void> {
      await supabaseAdmin.storage.from(BUCKET).remove([path])
    },
    async signedUrls(paths: string[]): Promise<(string | null)[]> {
      if (!paths.length) return []
      const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUrls(paths, SIGNED_URL_TTL)
      if (error) throw new Error(error.message)
      return (data ?? []).map((d) => d.signedUrl ?? null)
    },
  },
}
