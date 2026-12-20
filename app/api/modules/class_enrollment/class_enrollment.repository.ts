import { supabaseAdmin } from "@/lib/supabase-admin"
import type { EnrollmentClass, EnrollmentKid } from "./class_enrollment.types"

// Enrollment writes go through save_kid_booking() (KidBookingsRepository.save); the older
// enroll_kid_in_class() function is no longer called.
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
