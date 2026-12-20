import { supabaseAdmin } from "@/lib/supabase-admin"
import type { SensitiveAccessEntry, SensitiveAccessRow } from "./sensitive_access.types"

type Person = { name: string; lastname: string }
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v)

export const SensitiveAccessRepository = {
  async insert(row: SensitiveAccessRow): Promise<void> {
    const { error } = await supabaseAdmin.from("sensitive_data_access_log").insert(row)
    if (error) throw new Error(error.message)
  },

  /** Every logged access that returned this child's data (GIN index on kid_ids). */
  async findForKid(tenantId: string, kidId: string, limit: number): Promise<SensitiveAccessEntry[]> {
    return findContaining(tenantId, "kid_ids", kidId, limit)
  },

  /** Accesses to one child-protection concern (resource child_protection), newest first. */
  async findForConcern(tenantId: string, concernId: string, limit: number): Promise<SensitiveAccessEntry[]> {
    const { data, error } = await supabaseAdmin
      .from("sensitive_data_access_log")
      .select("id, user_id, resource, action, context, subject_type, created_at, users ( name, lastname )")
      .eq("tenant_id", tenantId)
      .eq("resource", "child_protection")
      .eq("subject_type", "concern")
      .eq("subject_id", concernId)
      .order("created_at", { ascending: false })
      .limit(limit)
    if (error) throw new Error(error.message)
    return (data ?? []).map(toEntry)
  },

  /** Every logged access that returned this staff member's checks (GIN index on user_ids). */
  async findForStaff(tenantId: string, staffId: string, limit: number): Promise<SensitiveAccessEntry[]> {
    return findContaining(tenantId, "user_ids", staffId, limit)
  },
}

async function findContaining(tenantId: string, column: "kid_ids" | "user_ids", id: string, limit: number): Promise<SensitiveAccessEntry[]> {
  const query = supabaseAdmin
    .from("sensitive_data_access_log")
    .select("id, user_id, resource, action, context, subject_type, created_at, users ( name, lastname )")
    .eq("tenant_id", tenantId)
    .contains(column, [id])
    .order("created_at", { ascending: false })
    .limit(limit)
  // The staff-check log is visible independently of payroll permission.
  if (column === "user_ids") query.eq("resource", "staff_checks")
  // A child's Health access log must not reveal that a child-protection concern exists.
  if (column === "kid_ids") query.neq("resource", "child_protection")
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return (data ?? []).map(toEntry)
}

type LogRow = { id: string; user_id: string; resource: string; action: SensitiveAccessEntry["action"]; context: string; subject_type: string; created_at: string; users: unknown }

function toEntry(r: LogRow): SensitiveAccessEntry {
  const u = one(r.users as Person | Person[] | null)
  return {
    id: r.id, user_id: r.user_id, user_name: u ? `${u.name} ${u.lastname}` : null,
    resource: r.resource, action: r.action, context: r.context, subject_type: r.subject_type, created_at: r.created_at,
  }
}
