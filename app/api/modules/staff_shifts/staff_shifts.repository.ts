import { supabaseAdmin } from "@/lib/supabase-admin"
import type { Qualification } from "@/lib/ratio-engine"
import type { LeaveOverlap, StaffShift } from "./staff_shifts.types"

const COLUMNS = "id, tenant_id, user_id, location_id, class_id, starts_at, ends_at, break_minutes, status, notes, created_by, created_at, updated_at"

type One<T> = T | T[] | null
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? v[0] ?? null : v)

export type ShiftRow = StaffShift & { user_name: string; class_name: string | null }

/** work_tracking ratio fields of one staff member over time. */
export type WorkRecord = {
  user_id: string
  start_date: string | null
  end_date: string | null
  position_name: string | null
  qualification_level: Qualification | null
  counts_toward_ratio: boolean
  employment_percentage: number | null
}

function toRow(r: Record<string, unknown>): ShiftRow {
  const { users, classes, ...rest } = r as Record<string, unknown> & {
    users: One<{ name: string | null; lastname: string | null }>
    classes: One<{ name: string }>
  }
  const u = one(users)
  return {
    ...(rest as unknown as StaffShift),
    break_minutes: Number(rest.break_minutes ?? 0),
    user_name: u ? `${u.name ?? ""} ${u.lastname ?? ""}`.trim() : "",
    class_name: one(classes)?.name ?? null,
  }
}

export const StaffShiftsRepository = {
  /** Shifts starting in [fromIso, toIso), optionally for one location / class; cancelled ones only if asked. */
  async list(tenantId: string, a: { fromIso: string; toIso: string; locationId?: string; classIds?: string[]; userId?: string; includeCancelled?: boolean }): Promise<ShiftRow[]> {
    let q = supabaseAdmin
      .from("staff_shifts")
      .select(`${COLUMNS}, users!staff_shifts_user_id_fkey ( name, lastname ), classes ( name )`)
      .eq("tenant_id", tenantId)
      .gte("starts_at", a.fromIso)
      .lt("starts_at", a.toIso)
    if (a.locationId) q = q.eq("location_id", a.locationId)
    if (a.classIds) q = q.in("class_id", a.classIds.length ? a.classIds : ["00000000-0000-0000-0000-000000000000"])
    if (a.userId) q = q.eq("user_id", a.userId)
    if (!a.includeCancelled) q = q.neq("status", "cancelled")
    const { data, error } = await q.order("starts_at")
    if (error) throw new Error(error.message)
    return (data ?? []).map((r) => toRow(r as Record<string, unknown>))
  },

  async findById(tenantId: string, id: string): Promise<ShiftRow | null> {
    const { data, error } = await supabaseAdmin
      .from("staff_shifts")
      .select(`${COLUMNS}, users!staff_shifts_user_id_fkey ( name, lastname ), classes ( name )`)
      .eq("tenant_id", tenantId).eq("id", id).maybeSingle()
    if (error) throw new Error(error.message)
    return data ? toRow(data as Record<string, unknown>) : null
  },

  /** The user's other active shifts overlapping [startsAt, endsAt). */
  async overlapping(tenantId: string, userId: string, startsAt: string, endsAt: string, exceptId: string | null): Promise<StaffShift[]> {
    let q = supabaseAdmin
      .from("staff_shifts").select(COLUMNS)
      .eq("tenant_id", tenantId).eq("user_id", userId).neq("status", "cancelled")
      .lt("starts_at", endsAt).gt("ends_at", startsAt)
    if (exceptId) q = q.neq("id", exceptId)
    const { data, error } = await q
    if (error) throw new Error(error.message)
    return (data ?? []) as StaffShift[]
  },

  async insert(row: Omit<StaffShift, "id" | "created_at" | "updated_at">): Promise<string> {
    const { data, error } = await supabaseAdmin.from("staff_shifts").insert(row).select("id").single()
    if (error) throw new Error(error.message)
    return data.id as string
  },

  async update(tenantId: string, id: string, patch: Partial<StaffShift>): Promise<void> {
    const { error } = await supabaseAdmin
      .from("staff_shifts").update({ ...patch, updated_at: new Date().toISOString() }).eq("tenant_id", tenantId).eq("id", id)
    if (error) throw new Error(error.message)
  },

  async delete(tenantId: string, id: string): Promise<void> {
    const { error } = await supabaseAdmin.from("staff_shifts").delete().eq("tenant_id", tenantId).eq("id", id)
    if (error) throw new Error(error.message)
  },

  // ── Lookups (all tenant-scoped) ──────────────────────────────────────────────────────────────

  async user(tenantId: string, userId: string): Promise<{ id: string; name: string; is_active: boolean } | null> {
    const { data, error } = await supabaseAdmin
      .from("users").select("id, name, lastname, is_active").eq("tenant_id", tenantId).eq("id", userId).maybeSingle()
    if (error) throw new Error(error.message)
    return data ? { id: data.id, name: `${data.name ?? ""} ${data.lastname ?? ""}`.trim(), is_active: data.is_active !== false } : null
  },

  async users(tenantId: string): Promise<{ id: string; name: string; is_active: boolean }[]> {
    const { data, error } = await supabaseAdmin
      .from("users").select("id, name, lastname, is_active").eq("tenant_id", tenantId).order("name")
    if (error) throw new Error(error.message)
    return (data ?? []).map((u) => ({ id: u.id, name: `${u.name ?? ""} ${u.lastname ?? ""}`.trim(), is_active: u.is_active !== false }))
  },

  async location(tenantId: string, id: string): Promise<{ id: string; name: string } | null> {
    const { data, error } = await supabaseAdmin.from("locations").select("id, name").eq("tenant_id", tenantId).eq("id", id).maybeSingle()
    if (error) throw new Error(error.message)
    return data
  },

  async classInTenant(tenantId: string, id: string): Promise<{ id: string; location_id: string | null; name: string } | null> {
    const { data, error } = await supabaseAdmin.from("classes").select("id, location_id, name").eq("tenant_id", tenantId).eq("id", id).maybeSingle()
    if (error) throw new Error(error.message)
    return data
  },

  /** Approved or pending leave of the user covering `date`. */
  async leaveOn(tenantId: string, userId: string, date: string): Promise<LeaveOverlap[]> {
    const { data, error } = await supabaseAdmin
      .from("leave_requests").select("id, leave_type, status, start_date, end_date")
      .eq("tenant_id", tenantId).eq("user_id", userId).in("status", ["approved", "pending"])
      .lte("start_date", date).gte("end_date", date)
    if (error) throw new Error(error.message)
    return (data ?? []).map((l) => ({ leave_id: l.id, leave_type: l.leave_type, status: l.status as "approved" | "pending", start_date: l.start_date, end_date: l.end_date }))
  },

  /** Approved and pending leave overlapping [from, to] (roster week). */
  async leaveBetween(tenantId: string, from: string, to: string): Promise<(LeaveOverlap & { user_id: string })[]> {
    const { data, error } = await supabaseAdmin
      .from("leave_requests").select("id, user_id, leave_type, status, start_date, end_date")
      .eq("tenant_id", tenantId).in("status", ["approved", "pending"])
      .lte("start_date", to).gte("end_date", from)
    if (error) throw new Error(error.message)
    return (data ?? []).map((l) => ({ leave_id: l.id, user_id: l.user_id, leave_type: l.leave_type, status: l.status as "approved" | "pending", start_date: l.start_date, end_date: l.end_date }))
  },

  /** Every work_tracking row of the tenant (ratio fields; the row valid on a date wins). */
  async workRecords(tenantId: string): Promise<WorkRecord[]> {
    const { data, error } = await supabaseAdmin
      .from("work_tracking")
      .select("user_id, start_date, end_date, position_name, qualification_level, counts_toward_ratio, employment_percentage")
      .eq("tenant_id", tenantId)
    if (error) throw new Error(error.message)
    return (data ?? []).map((r) => ({
      ...r,
      counts_toward_ratio: r.counts_toward_ratio !== false,
      employment_percentage: r.employment_percentage === null || r.employment_percentage === undefined ? null : Number(r.employment_percentage),
    })) as WorkRecord[]
  },
}
