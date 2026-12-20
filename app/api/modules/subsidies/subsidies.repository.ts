import { supabaseAdmin } from "@/lib/supabase-admin"
import type { RunBooking, RunClass } from "@/lib/billing/calendar"
import type { RunSubsidy } from "@/lib/billing/subsidy"
import type { KidSubsidy, SubsidyProgram } from "./subsidies.types"

// Every query is scoped by tenant_id. Decision letters: documents with entity_type 'kid_subsidy',
// entity_id = kid_subsidies.id and no subject (they follow billing access, not documents access).

const PROGRAM_COLUMNS = "id, tenant_id, name, municipality, canton, payer_name, payer_address, notes, created_at, updated_at"
const SUBSIDY_COLUMNS = "id, tenant_id, kid_id, program_id, booking_id, valid_from, valid_until, amount_type, amount_minor, currency_id, percent, reference_number, confirmed_care_percentage, status, created_at, updated_at"
const ENTITY = "kid_subsidy"
const BUCKET = "documents"
const SIGNED_URL_TTL = 60 * 10

export class ProgramInUseError extends Error {}
export class ProgramNameTakenError extends Error {}

const toSubsidy = (r: Record<string, unknown>): KidSubsidy => ({
  ...(r as KidSubsidy),
  percent: r.percent === null || r.percent === undefined ? null : Number(r.percent),
  confirmed_care_percentage: r.confirmed_care_percentage === null || r.confirmed_care_percentage === undefined ? null : Number(r.confirmed_care_percentage),
})

export const SubsidiesRepository = {
  // ── Programmes ──────────────────────────────────────────────────────────────────────────────
  async programs(tenantId: string, ids?: string[]): Promise<SubsidyProgram[]> {
    let q = supabaseAdmin.from("subsidy_programs").select(PROGRAM_COLUMNS).eq("tenant_id", tenantId)
    if (ids) { if (!ids.length) return []; q = q.in("id", ids) }
    const { data, error } = await q.order("name")
    if (error) throw new Error(error.message)
    return (data ?? []) as SubsidyProgram[]
  },
  async program(tenantId: string, id: string): Promise<SubsidyProgram | null> {
    const { data, error } = await supabaseAdmin.from("subsidy_programs").select(PROGRAM_COLUMNS).eq("tenant_id", tenantId).eq("id", id).maybeSingle()
    if (error) throw new Error(error.message)
    return (data as SubsidyProgram | null) ?? null
  },
  async insertProgram(row: Omit<SubsidyProgram, "id" | "created_at" | "updated_at">): Promise<SubsidyProgram> {
    const { data, error } = await supabaseAdmin.from("subsidy_programs").insert([row]).select(PROGRAM_COLUMNS).single()
    if (error) {
      if (error.code === "23505") throw new ProgramNameTakenError("A programme with this name exists already")
      throw new Error(error.message)
    }
    return data as SubsidyProgram
  },
  async updateProgram(tenantId: string, id: string, patch: Partial<SubsidyProgram>): Promise<SubsidyProgram> {
    const { data, error } = await supabaseAdmin.from("subsidy_programs").update({ ...patch, updated_at: new Date().toISOString() })
      .eq("tenant_id", tenantId).eq("id", id).select(PROGRAM_COLUMNS).single()
    if (error) {
      if (error.code === "23505") throw new ProgramNameTakenError("A programme with this name exists already")
      throw new Error(error.message)
    }
    return data as SubsidyProgram
  },
  async deleteProgram(tenantId: string, id: string): Promise<void> {
    const { error } = await supabaseAdmin.from("subsidy_programs").delete().eq("tenant_id", tenantId).eq("id", id)
    if (error) {
      if (error.code === "23503") throw new ProgramInUseError("Children's subsidies use this programme")
      throw new Error(error.message)
    }
  },
  async programInvoiceCount(tenantId: string, programId: string): Promise<number> {
    const { count, error } = await supabaseAdmin.from("billing").select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId).eq("payer_type", "subsidy_program").eq("payer_id", programId)
    if (error) throw new Error(error.message)
    return count ?? 0
  },

  // ── Children's subsidies ───────────────────────────────────────────────────────────────────
  async subsidies(tenantId: string, f: { kidIds?: string[]; ids?: string[]; status?: string[] } = {}): Promise<KidSubsidy[]> {
    let q = supabaseAdmin.from("kid_subsidies").select(SUBSIDY_COLUMNS).eq("tenant_id", tenantId)
    if (f.kidIds) { if (!f.kidIds.length) return []; q = q.in("kid_id", f.kidIds) }
    if (f.ids) { if (!f.ids.length) return []; q = q.in("id", f.ids) }
    if (f.status?.length) q = q.in("status", f.status)
    const { data, error } = await q.order("valid_from", { ascending: false }).order("id").limit(5000)
    if (error) throw new Error(error.message)
    return (data ?? []).map(toSubsidy)
  },
  async subsidy(tenantId: string, id: string): Promise<KidSubsidy | null> {
    const { data, error } = await supabaseAdmin.from("kid_subsidies").select(SUBSIDY_COLUMNS).eq("tenant_id", tenantId).eq("id", id).maybeSingle()
    if (error) throw new Error(error.message)
    return data ? toSubsidy(data) : null
  },
  async insertSubsidy(row: Omit<KidSubsidy, "id" | "created_at" | "updated_at">): Promise<KidSubsidy> {
    const { data, error } = await supabaseAdmin.from("kid_subsidies").insert([row]).select(SUBSIDY_COLUMNS).single()
    if (error) throw new Error(error.message)
    return toSubsidy(data)
  },
  async updateSubsidy(tenantId: string, id: string, patch: Partial<KidSubsidy>): Promise<KidSubsidy> {
    const { data, error } = await supabaseAdmin.from("kid_subsidies").update({ ...patch, updated_at: new Date().toISOString() })
      .eq("tenant_id", tenantId).eq("id", id).select(SUBSIDY_COLUMNS).single()
    if (error) throw new Error(error.message)
    return toSubsidy(data)
  },
  async deleteSubsidy(tenantId: string, id: string): Promise<void> {
    const { error } = await supabaseAdmin.from("kid_subsidies").delete().eq("tenant_id", tenantId).eq("id", id)
    if (error) throw new Error(error.message)
  },

  /** Decisions of these children overlapping [from, to], with the programme name (monthly run). */
  async runSubsidies(tenantId: string, kidIds: string[], from: string, to: string): Promise<RunSubsidy[]> {
    if (!kidIds.length) return []
    const out: RunSubsidy[] = []
    for (let i = 0; i < kidIds.length; i += 150) {
      const { data, error } = await supabaseAdmin.from("kid_subsidies")
        .select(`${SUBSIDY_COLUMNS}, subsidy_programs ( name )`)
        .eq("tenant_id", tenantId).in("kid_id", kidIds.slice(i, i + 150))
        .lte("valid_from", to).or(`valid_until.is.null,valid_until.gte.${from}`)
        .order("id").limit(10_000)
      if (error) throw new Error(error.message)
      for (const r of (data ?? []) as Record<string, unknown>[]) {
        const p = r.subsidy_programs as { name: string } | { name: string }[] | null
        const s = toSubsidy(r)
        out.push({
          id: s.id, kid_id: s.kid_id, program_id: s.program_id, program_name: (Array.isArray(p) ? p[0]?.name : p?.name) ?? "Subsidy",
          booking_id: s.booking_id, valid_from: s.valid_from, valid_until: s.valid_until, amount_type: s.amount_type, amount_minor: s.amount_minor,
          currency_id: s.currency_id, percent: s.percent, reference_number: s.reference_number, confirmed_care_percentage: s.confirmed_care_percentage, status: s.status,
        })
      }
    }
    return out
  },

  // ── The child (lookups) ────────────────────────────────────────────────────────────────────
  async kid(tenantId: string, id: string): Promise<{ id: string; firstname: string; lastname: string; date_of_birth: string | null; family_id: string | null } | null> {
    const { data, error } = await supabaseAdmin.from("kids").select("id, firstname, lastname, date_of_birth, family_id").eq("tenant_id", tenantId).eq("id", id).maybeSingle()
    if (error) throw new Error(error.message)
    return data
  },
  async kidNames(tenantId: string, ids: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>()
    for (let i = 0; i < ids.length; i += 150) {
      const { data, error } = await supabaseAdmin.from("kids").select("id, firstname, lastname").eq("tenant_id", tenantId).in("id", ids.slice(i, i + 150))
      if (error) throw new Error(error.message)
      for (const k of data ?? []) out.set(k.id as string, `${k.firstname ?? ""} ${k.lastname ?? ""}`.trim())
    }
    return out
  },
  async familyPlan(tenantId: string, familyId: string | null): Promise<string | null> {
    if (!familyId) return null
    const { data, error } = await supabaseAdmin.from("families").select("plan").eq("tenant_id", tenantId).eq("id", familyId).maybeSingle()
    if (error) throw new Error(error.message)
    return (data?.plan as string | null) ?? null
  },
  /** The children's bookings (any status), for warnings and the place confirmation. */
  async bookings(tenantId: string, kidIds: string[]): Promise<(RunBooking & { status: string })[]> {
    if (!kidIds.length) return []
    const out: (RunBooking & { status: string })[] = []
    for (let i = 0; i < kidIds.length; i += 150) {
      const { data, error } = await supabaseAdmin.from("kid_bookings")
        .select("id, kid_id, class_id, valid_from, valid_until, days, care_percentage, status")
        .eq("tenant_id", tenantId).in("kid_id", kidIds.slice(i, i + 150)).order("valid_from").limit(10_000)
      if (error) throw new Error(error.message)
      for (const b of data ?? []) out.push({ ...(b as RunBooking & { status: string }), care_percentage: Number(b.care_percentage) })
    }
    return out
  },
  async classes(tenantId: string, ids: string[]): Promise<Map<string, RunClass & { name: string }>> {
    if (!ids.length) return new Map()
    const { data, error } = await supabaseAdmin.from("classes").select("id, name, location_id, schedule").eq("tenant_id", tenantId).in("id", ids)
    if (error) throw new Error(error.message)
    return new Map((data ?? []).map((c) => [c.id as string, c as RunClass & { name: string }]))
  },

  // ── Decision letters ───────────────────────────────────────────────────────────────────────
  files: {
    async list(tenantId: string, subsidyIds: string[]): Promise<{ id: string; entity_id: string; file_url: string; created_at: string }[]> {
      if (!subsidyIds.length) return []
      const { data, error } = await supabaseAdmin.from("documents").select("id, entity_id, file_url, created_at")
        .eq("tenant_id", tenantId).eq("entity_type", ENTITY).in("entity_id", subsidyIds).order("created_at")
      if (error) throw new Error(error.message)
      return (data ?? []) as { id: string; entity_id: string; file_url: string; created_at: string }[]
    },
    async upload(path: string, file: File): Promise<void> {
      const { error } = await supabaseAdmin.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false })
      if (error) throw new Error(error.message)
    },
    async insert(tenantId: string, subsidyId: string, path: string): Promise<{ id: string; created_at: string }> {
      const { data, error } = await supabaseAdmin.from("documents")
        .insert([{ tenant_id: tenantId, file_url: path, entity_type: ENTITY, entity_id: subsidyId, kid_id: null, user_id: null, family_id: null, parent_id: null, class_id: null, category: null }])
        .select("id, created_at").single()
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
