import { supabaseAdmin } from "@/lib/supabase-admin"
import type { Notification } from "./notifications.types"

const COLUMNS = "id, tenant_id, user_id, role_id, type, title, body, entity_type, entity_id, read_at, created_at"
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The rows a user sees: addressed to them, or to their role. Only UUIDs go into the filter. */
function recipientFilter(userId: string, roleId: string | null): string {
  if (!UUID_RE.test(userId) || (roleId !== null && !UUID_RE.test(roleId))) throw new Error("Invalid recipient id")
  return roleId ? `user_id.eq.${userId},role_id.eq.${roleId}` : `user_id.eq.${userId}`
}

export const NotificationsRepository = {
  async insert(row: Omit<Notification, "id" | "read_at" | "created_at">): Promise<Notification> {
    const { data, error } = await supabaseAdmin.from("notifications").insert([row]).select(COLUMNS).single()
    if (error) throw new Error(error.message)
    return data as Notification
  },

  /**
   * Inserts unless a notification with this (tenant_id, dedupe_key) exists; null when it did
   * (unique index notifications_tenant_dedupe_key_idx, 20261220160200).
   */
  async insertOnce(row: Omit<Notification, "id" | "read_at" | "created_at">, dedupeKey: string): Promise<Notification | null> {
    const { data, error } = await supabaseAdmin
      .from("notifications")
      .upsert([{ ...row, dedupe_key: dedupeKey }], { onConflict: "tenant_id,dedupe_key", ignoreDuplicates: true })
      .select(COLUMNS)
    if (error) throw new Error(error.message)
    return ((data ?? [])[0] as Notification | undefined) ?? null
  },

  async findForUser(tenantId: string, userId: string, roleId: string | null, limit: number): Promise<Notification[]> {
    const { data, error } = await supabaseAdmin
      .from("notifications")
      .select(COLUMNS)
      .eq("tenant_id", tenantId)
      .or(recipientFilter(userId, roleId))
      .order("created_at", { ascending: false })
      .limit(limit)
    if (error) throw new Error(error.message)
    return (data ?? []) as Notification[]
  },

  async countUnread(tenantId: string, userId: string, roleId: string | null): Promise<number> {
    const { count, error } = await supabaseAdmin
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .or(recipientFilter(userId, roleId))
      .is("read_at", null)
    if (error) throw new Error(error.message)
    return count ?? 0
  },

  /** Marks unread rows the user can see as read. id = null → all of them. Returns ids changed. */
  async markRead(tenantId: string, userId: string, roleId: string | null, id: string | null): Promise<string[]> {
    let q = supabaseAdmin
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("tenant_id", tenantId)
      .or(recipientFilter(userId, roleId))
      .is("read_at", null)
    if (id) q = q.eq("id", id)
    const { data, error } = await q.select("id")
    if (error) throw new Error(error.message)
    return ((data ?? []) as { id: string }[]).map((r) => r.id)
  },

  async userRoleId(tenantId: string, userId: string): Promise<string | null> {
    const { data, error } = await supabaseAdmin
      .from("users").select("role_id").eq("tenant_id", tenantId).eq("id", userId).maybeSingle()
    if (error) throw new Error(error.message)
    return (data as { role_id: string | null } | null)?.role_id ?? null
  },

  async userInTenant(tenantId: string, userId: string): Promise<boolean> {
    const { data, error } = await supabaseAdmin
      .from("users").select("id").eq("tenant_id", tenantId).eq("id", userId).maybeSingle()
    if (error) throw new Error(error.message)
    return !!data
  },

  async roleInTenant(tenantId: string, roleId: string): Promise<boolean> {
    const { data, error } = await supabaseAdmin
      .from("roles").select("id").eq("tenant_id", tenantId).eq("id", roleId).maybeSingle()
    if (error) throw new Error(error.message)
    return !!data
  },

  /** Email addresses of the recipients (active users only). */
  async recipientEmails(tenantId: string, userId: string | null, roleId: string | null): Promise<string[]> {
    let q = supabaseAdmin.from("users").select("email, is_active").eq("tenant_id", tenantId)
    q = userId ? q.eq("id", userId) : q.eq("role_id", roleId as string)
    const { data, error } = await q
    if (error) throw new Error(error.message)
    return ((data ?? []) as { email: string | null; is_active: boolean | null }[])
      .filter((u) => u.is_active !== false && !!u.email)
      .map((u) => u.email as string)
  },
}
