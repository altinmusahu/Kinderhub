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
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => {
    const u = one(r.users as Person | Person[] | null)
    return {
      id: r.id, user_id: r.user_id, user_name: u ? `${u.name} ${u.lastname}` : null,
      resource: r.resource, action: r.action, context: r.context, subject_type: r.subject_type, created_at: r.created_at,
    }
  })
}
