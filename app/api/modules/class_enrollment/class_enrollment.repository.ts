import { supabaseAdmin } from "@/lib/supabase-admin"
import type { EnrollmentClass, EnrollmentKid, EnrollmentResultCode } from "./class_enrollment.types"

export const ClassEnrollmentRepository = {
  async findClass(classId: string, tenantId: string): Promise<EnrollmentClass | null> {
    const { data, error } = await supabaseAdmin
      .from("classes")
      .select("id, name, capacity, min_age_months, max_age_months, starts_at")
      .eq("id", classId)
      .eq("tenant_id", tenantId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) return null
    return {
      id: data.id,
      name: data.name,
      capacity: Number(data.capacity),
      min_age_months: data.min_age_months ?? null,
      max_age_months: data.max_age_months ?? null,
      starts_at: data.starts_at ?? null,
    }
  },

  async findKid(kidId: string, tenantId: string): Promise<EnrollmentKid | null> {
    const { data, error } = await supabaseAdmin
      .from("kids")
      .select("id, firstname, lastname, date_of_birth, class_id, family_id")
      .eq("id", kidId)
      .eq("tenant_id", tenantId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    return data ?? null
  },

  async countEnrolled(classId: string, tenantId: string): Promise<number> {
    const { count, error } = await supabaseAdmin
      .from("kids")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("class_id", classId)
    if (error) throw new Error(error.message)
    return count ?? 0
  },

  /**
   * Locks the class row, re-counts and enrolls in one transaction (enroll_kid_in_class,
   * migration 20261219110200), writing the override audit row in the same transaction.
   */
  async enrollAtomically(args: {
    tenantId: string
    classId: string
    kidId: string
    createdBy: string
    overrideReason: string | null
    kidAgeMonths: number | null
    referenceDate: string
  }): Promise<EnrollmentResultCode> {
    const { data, error } = await supabaseAdmin.rpc("enroll_kid_in_class", {
      p_tenant_id: args.tenantId,
      p_class_id: args.classId,
      p_kid_id: args.kidId,
      p_created_by: args.createdBy,
      p_override_reason: args.overrideReason,
      p_kid_age_months: args.kidAgeMonths,
      p_reference_date: args.referenceDate,
    })
    if (error) throw new Error(error.message)
    return data as EnrollmentResultCode
  },

  async findOverriddenKidIds(classId: string, tenantId: string): Promise<string[]> {
    const { data, error } = await supabaseAdmin
      .from("class_enrollment_overrides")
      .select("kid_id")
      .eq("tenant_id", tenantId)
      .eq("class_id", classId)
    if (error) throw new Error(error.message)
    return [...new Set((data ?? []).map((r) => r.kid_id as string))]
  },
}
