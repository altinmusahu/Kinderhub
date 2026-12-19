import { supabaseAdmin } from "@/lib/supabase-admin"
import { tenantKidTable } from "@/lib/tenant-table"
import type { HealthAccessAction, HealthAccessContext } from "@/lib/kid-health"
import type {
  KidAllergy, KidHealthAccessLogEntry, KidMedicalNote, KidMedicationLog, KidMedicationPlan,
} from "./kid_health.types"

const LOG_COLUMNS = `
  id, tenant_id, plan_id, kid_id, given_at, dose_given, given_by_user_id, witnessed_by_user_id, notes, created_at,
  given_by:users!kid_medication_logs_given_by_user_id_fkey ( name, lastname ),
  witnessed_by:users!kid_medication_logs_witnessed_by_user_id_fkey ( name, lastname )
`
type Person = { name: string; lastname: string }
type RawLog = Omit<KidMedicationLog, "given_by_name" | "witnessed_by_name"> & {
  given_by: Person | Person[] | null
  witnessed_by: Person | Person[] | null
}
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v)
const fullName = (p: Person | null) => (p ? `${p.name} ${p.lastname}` : null)
function toLog(raw: RawLog): KidMedicationLog {
  const { given_by, witnessed_by, ...rest } = raw
  return { ...rest, given_by_name: fullName(one(given_by)), witnessed_by_name: fullName(one(witnessed_by)) }
}

export const KidHealthRepository = {
  allergies: tenantKidTable<KidAllergy>("kid_allergies"),
  notes: tenantKidTable<KidMedicalNote>("kid_medical_notes", "*", { column: "created_at", ascending: true }),
  medications: tenantKidTable<KidMedicationPlan>("kid_medication_plans", "*", { column: "start_date", ascending: false }),
  medicationLogsTable: tenantKidTable<RawLog>("kid_medication_logs", LOG_COLUMNS),

  async medicationLogsForKid(tenantId: string, kidId: string, limitPerKid = 50): Promise<KidMedicationLog[]> {
    const { data, error } = await supabaseAdmin
      .from("kid_medication_logs")
      .select(LOG_COLUMNS)
      .eq("tenant_id", tenantId)
      .eq("kid_id", kidId)
      .order("given_at", { ascending: false })
      .limit(limitPerKid)
    if (error) throw new Error(error.message)
    return ((data ?? []) as unknown as RawLog[]).map(toLog)
  },

  async countLogsForPlan(tenantId: string, planId: string): Promise<number> {
    const { count, error } = await supabaseAdmin
      .from("kid_medication_logs")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("plan_id", planId)
    if (error) throw new Error(error.message)
    return count ?? 0
  },

  toLog,

  /** Kids in a class (names only), tenant-scoped. */
  async findClassKids(tenantId: string, classId: string): Promise<{ id: string; firstname: string; lastname: string; date_of_birth: string | null }[]> {
    const { data, error } = await supabaseAdmin
      .from("kids")
      .select("id, firstname, lastname, date_of_birth")
      .eq("tenant_id", tenantId)
      .eq("class_id", classId)
      .order("firstname", { ascending: true })
    if (error) throw new Error(error.message)
    return data ?? []
  },

  /** Allergen categories per kid in a class — no names, no free text. Used for menu counts. */
  async findClassAllergenCategories(tenantId: string, classId: string): Promise<{ kid_id: string; allergen_category: string }[]> {
    const { data, error } = await supabaseAdmin
      .from("kid_allergies")
      .select("kid_id, allergen_category, kids!inner ( class_id )")
      .eq("tenant_id", tenantId)
      .eq("kids.class_id", classId)
    if (error) throw new Error(error.message)
    return (data ?? []).map((r) => ({ kid_id: r.kid_id, allergen_category: r.allergen_category }))
  },

  async findAllKidsForExport(tenantId: string): Promise<{ id: string; firstname: string; lastname: string; date_of_birth: string | null; class_name: string | null }[]> {
    const { data, error } = await supabaseAdmin
      .from("kids")
      .select("id, firstname, lastname, date_of_birth, classes ( name )")
      .eq("tenant_id", tenantId)
      .order("lastname", { ascending: true })
    if (error) throw new Error(error.message)
    return (data ?? []).map((k) => {
      const cls = one(k.classes as { name: string } | { name: string }[] | null)
      return { id: k.id, firstname: k.firstname, lastname: k.lastname, date_of_birth: k.date_of_birth, class_name: cls?.name ?? null }
    })
  },

  async insertAccessLog(rows: { tenant_id: string; kid_id: string; user_id: string; action: HealthAccessAction; context: HealthAccessContext }[]): Promise<void> {
    if (rows.length === 0) return
    const { error } = await supabaseAdmin.from("kid_health_access_log").insert(rows)
    if (error) throw new Error(error.message)
  },

  async findAccessLog(tenantId: string, kidId: string, limit = 200): Promise<KidHealthAccessLogEntry[]> {
    const { data, error } = await supabaseAdmin
      .from("kid_health_access_log")
      .select("id, kid_id, user_id, action, context, created_at, users ( name, lastname )")
      .eq("tenant_id", tenantId)
      .eq("kid_id", kidId)
      .order("created_at", { ascending: false })
      .limit(limit)
    if (error) throw new Error(error.message)
    return (data ?? []).map((r) => {
      const u = one(r.users as Person | Person[] | null)
      return { id: r.id, kid_id: r.kid_id, user_id: r.user_id, user_name: fullName(u), action: r.action, context: r.context, created_at: r.created_at }
    })
  },
}
