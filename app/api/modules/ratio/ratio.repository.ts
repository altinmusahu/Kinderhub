import { supabaseAdmin } from "@/lib/supabase-admin"
import { normaliseDays, type BookingDays } from "@/lib/bookings"
import type { DayAttendance, DayBooking, DayClass } from "@/lib/ratio-day"

type One<T> = T | T[] | null
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? v[0] ?? null : v)
type KidRef = { date_of_birth: string | null; firstname: string | null; lastname: string | null }
const kidName = (k: KidRef | null) => (k ? `${k.firstname ?? ""} ${k.lastname ?? ""}`.trim() : "")

export type RatioClass = DayClass & { capacity: number }

export const RatioRepository = {
  async classes(tenantId: string, f: { locationId?: string; classId?: string } = {}): Promise<RatioClass[]> {
    let q = supabaseAdmin.from("classes").select("id, name, location_id, schedule, capacity").eq("tenant_id", tenantId)
    if (f.locationId) q = q.eq("location_id", f.locationId)
    if (f.classId) q = q.eq("id", f.classId)
    const { data, error } = await q.order("name")
    if (error) throw new Error(error.message)
    return (data ?? []).map((c) => ({ ...c, capacity: Number(c.capacity ?? 0), schedule: (c.schedule as Record<string, unknown> | null) ?? null }))
  },

  async locations(tenantId: string): Promise<{ id: string; name: string }[]> {
    const { data, error } = await supabaseAdmin.from("locations").select("id, name").eq("tenant_id", tenantId).order("name")
    if (error) throw new Error(error.message)
    return data ?? []
  },

  /** Active bookings of these classes overlapping [from, to], with the child's birth date. */
  async bookings(tenantId: string, classIds: string[], from: string, to: string): Promise<DayBooking[]> {
    if (!classIds.length) return []
    const { data, error } = await supabaseAdmin
      .from("kid_bookings")
      .select("kid_id, class_id, valid_from, valid_until, days, kids ( date_of_birth, firstname, lastname )")
      .eq("tenant_id", tenantId).eq("status", "active").in("class_id", classIds)
      .lte("valid_from", to).or(`valid_until.is.null,valid_until.gte.${from}`)
    if (error) throw new Error(error.message)
    return (data ?? []).map((r) => {
      const k = one(r.kids as One<KidRef>)
      return {
        kid_id: r.kid_id, class_id: r.class_id, valid_from: r.valid_from, valid_until: r.valid_until,
        days: normaliseDays(r.days as BookingDays | null), date_of_birth: k?.date_of_birth ?? null, kid_name: kidName(k),
      }
    })
  },

  /** Check-ins of these classes between two dates, with the child's birth date. */
  async attendance(tenantId: string, classIds: string[], from: string, to: string): Promise<DayAttendance[]> {
    if (!classIds.length) return []
    const { data, error } = await supabaseAdmin
      .from("kid_attendance")
      .select("kid_id, class_id, date, check_in, check_out, status, kids ( date_of_birth, firstname, lastname )")
      .eq("tenant_id", tenantId).in("class_id", classIds).gte("date", from).lte("date", to)
    if (error) throw new Error(error.message)
    return (data ?? []).map((r) => {
      const k = one(r.kids as One<KidRef>)
      return {
        kid_id: r.kid_id, class_id: r.class_id, date: r.date, check_in: r.check_in, check_out: r.check_out, status: r.status,
        date_of_birth: k?.date_of_birth ?? null, kid_name: kidName(k),
      }
    })
  },
}
