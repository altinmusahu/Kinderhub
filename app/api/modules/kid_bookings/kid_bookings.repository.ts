import { supabaseAdmin } from "@/lib/supabase-admin"
import { normaliseDays, type BookingDays, type BookingSpan } from "@/lib/bookings"
import type { BookingClass, BookingStatus, KidBooking, KidBookingView, SaveBookingResult } from "./kid_bookings.types"

type KidName = { firstname: string | null; lastname: string | null }

const COLUMNS = "id, tenant_id, kid_id, class_id, valid_from, valid_until, days, care_percentage, status, migrated, created_at, updated_at"

function toBooking(row: Record<string, unknown>): KidBooking {
  return {
    ...(row as unknown as KidBooking),
    days: normaliseDays(row.days as BookingDays | null),
    care_percentage: Number(row.care_percentage ?? 0),
  }
}

export const KidBookingsRepository = {
  async listForKid(tenantId: string, kidId: string): Promise<KidBookingView[]> {
    const { data, error } = await supabaseAdmin
      .from("kid_bookings")
      .select(`${COLUMNS}, classes ( name )`)
      .eq("tenant_id", tenantId)
      .eq("kid_id", kidId)
      .order("valid_from", { ascending: false })
    if (error) throw new Error(error.message)
    return (data ?? []).map((row) => {
      const { classes, ...rest } = row as Record<string, unknown> & { classes: { name: string } | { name: string }[] | null }
      const cls = Array.isArray(classes) ? classes[0] : classes
      return { ...toBooking(rest), class_name: cls?.name ?? null }
    })
  },

  async findById(tenantId: string, id: string): Promise<KidBooking | null> {
    const { data, error } = await supabaseAdmin
      .from("kid_bookings").select(COLUMNS).eq("tenant_id", tenantId).eq("id", id).maybeSingle()
    if (error) throw new Error(error.message)
    return data ? toBooking(data) : null
  },

  /** Active bookings of one class (capacity check). */
  async activeForClass(tenantId: string, classId: string): Promise<BookingSpan[]> {
    const { data, error } = await supabaseAdmin
      .from("kid_bookings")
      .select("kid_id, valid_from, valid_until, days")
      .eq("tenant_id", tenantId)
      .eq("class_id", classId)
      .eq("status", "active")
    if (error) throw new Error(error.message)
    return (data ?? []).map((r) => ({ ...r, days: normaliseDays(r.days as BookingDays | null) }))
  },

  /** Active bookings still running on or after `from`, with the child's name (forecast). */
  async activeFrom(tenantId: string, from: string): Promise<(KidBooking & { kid_name: string })[]> {
    const { data, error } = await supabaseAdmin
      .from("kid_bookings")
      .select(`${COLUMNS}, kids ( firstname, lastname )`)
      .eq("tenant_id", tenantId)
      .eq("status", "active")
      .or(`valid_until.is.null,valid_until.gte.${from}`)
    if (error) throw new Error(error.message)
    return (data ?? []).map((row) => {
      const { kids, ...rest } = row as Record<string, unknown> & { kids: KidName | KidName[] | null }
      const k = Array.isArray(kids) ? kids[0] : kids
      return { ...toBooking(rest), kid_name: k ? `${k.firstname ?? ""} ${k.lastname ?? ""}`.trim() : "" }
    })
  },

  /** Every class of the tenant (forecast rows). */
  async listClasses(tenantId: string): Promise<BookingClass[]> {
    const { data, error } = await supabaseAdmin
      .from("classes")
      .select("id, name, capacity, min_age_months, max_age_months, starts_at, schedule")
      .eq("tenant_id", tenantId)
      .order("name")
    if (error) throw new Error(error.message)
    return (data ?? []).map((c) => ({ ...c, capacity: Number(c.capacity ?? 0), schedule: (c.schedule as Record<string, unknown> | null) ?? null }))
  },

  async findClass(tenantId: string, classId: string): Promise<BookingClass | null> {
    const { data, error } = await supabaseAdmin
      .from("classes")
      .select("id, name, capacity, min_age_months, max_age_months, starts_at, schedule")
      .eq("tenant_id", tenantId)
      .eq("id", classId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) return null
    return { ...data, capacity: Number(data.capacity ?? 0), schedule: (data.schedule as Record<string, unknown> | null) ?? null }
  },

  /** Creates or updates a booking in one locked transaction (migration 20261220140200). */
  async save(args: {
    tenantId: string
    bookingId: string | null
    kidId: string
    classId: string
    days: Record<string, string>
    validFrom: string
    validUntil: string | null
    status: BookingStatus
    carePercentage: number
    createdBy: string | null
    overrideReason: string | null
    kidAgeMonths: number | null
    referenceDate: string | null
    today: string
  }): Promise<SaveBookingResult> {
    const { data, error } = await supabaseAdmin.rpc("save_kid_booking", {
      p_tenant_id: args.tenantId,
      p_booking_id: args.bookingId,
      p_kid_id: args.kidId,
      p_class_id: args.classId,
      p_days: args.days,
      p_valid_from: args.validFrom,
      p_valid_until: args.validUntil,
      p_status: args.status,
      p_care_percentage: args.carePercentage,
      p_created_by: args.createdBy,
      p_override_reason: args.overrideReason,
      p_kid_age_months: args.kidAgeMonths,
      p_reference_date: args.referenceDate,
      p_today: args.today,
    })
    if (error) throw new Error(error.message)
    return data as SaveBookingResult
  },

  /** A planned booking that never became a contract (offer withdrawn). */
  async deletePlanned(tenantId: string, id: string): Promise<boolean> {
    const { data, error } = await supabaseAdmin
      .from("kid_bookings").delete().eq("tenant_id", tenantId).eq("id", id).eq("status", "planned").select("id")
    if (error) throw new Error(error.message)
    return (data ?? []).length > 0
  },

  // ── Daily sync (cron) ───────────────────────────────────────────────────────────────────────

  async tenantIds(): Promise<string[]> {
    const { data, error } = await supabaseAdmin.from("tenants").select("id")
    if (error) throw new Error(error.message)
    return (data ?? []).map((t) => t.id as string)
  },

  /** Active bookings whose end date has passed → ended. Returns their kid ids. */
  async endExpired(tenantId: string, today: string): Promise<string[]> {
    const { data, error } = await supabaseAdmin
      .from("kid_bookings")
      .update({ status: "ended", updated_at: new Date().toISOString() })
      .eq("tenant_id", tenantId)
      .eq("status", "active")
      .lt("valid_until", today)
      .select("kid_id")
    if (error) throw new Error(error.message)
    return [...new Set((data ?? []).map((r) => r.kid_id as string))]
  },

  /** Kids whose class_id may be out of date: an active booking starts today or ended above. */
  async startingToday(tenantId: string, today: string): Promise<string[]> {
    const { data, error } = await supabaseAdmin
      .from("kid_bookings").select("kid_id").eq("tenant_id", tenantId).eq("status", "active").eq("valid_from", today)
    if (error) throw new Error(error.message)
    return [...new Set((data ?? []).map((r) => r.kid_id as string))]
  },

  /** Active bookings of these kids that cover today or later (for the sync). */
  async activeForKids(tenantId: string, kidIds: string[]): Promise<KidBooking[]> {
    if (kidIds.length === 0) return []
    const { data, error } = await supabaseAdmin
      .from("kid_bookings").select(COLUMNS).eq("tenant_id", tenantId).eq("status", "active").in("kid_id", kidIds)
    if (error) throw new Error(error.message)
    return (data ?? []).map(toBooking)
  },

  async setKidClass(tenantId: string, kidId: string, classId: string | null, status?: "enrolled" | "left"): Promise<void> {
    const patch: Record<string, unknown> = { class_id: classId }
    if (status) patch.status = status
    const { error } = await supabaseAdmin.from("kids").update(patch).eq("tenant_id", tenantId).eq("id", kidId)
    if (error) throw new Error(error.message)
  },
}
