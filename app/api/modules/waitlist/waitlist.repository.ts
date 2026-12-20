import { supabaseAdmin } from "@/lib/supabase-admin"
import { normaliseDays, type BookingDays } from "@/lib/bookings"
import type { ClassTransferEvent, WaitlistEntry, WaitlistInsert, WaitlistRow, WaitlistStage } from "./waitlist.types"

const COLUMNS = "id, tenant_id, kid_id, class_id, created_at, stage, desired_start_date, desired_days, location_id, source, sibling_enrolled, employer_partner, priority_score, notes, updated_at"
const JOINED = `${COLUMNS}, kids ( firstname, lastname, date_of_birth, family_id, status, families ( name ) ), waitlisted_class:classes ( name ), locations ( name )`

type One<T> = T | T[] | null | undefined
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null)

type JoinedRow = WaitlistRow & {
  kids: One<{ firstname: string; lastname: string; date_of_birth: string | null; family_id: string | null; status: string | null; families: One<{ name: string }> }>
  waitlisted_class: One<{ name: string }>
  locations: One<{ name: string }>
}

function toEntry(row: JoinedRow): WaitlistEntry {
  const { kids, waitlisted_class, locations, ...rest } = row
  const kid = one(kids)
  return {
    ...rest,
    stage: (rest.stage ?? "enquiry") as WaitlistStage,
    desired_days: rest.desired_days ? normaliseDays(rest.desired_days as BookingDays) : null,
    sibling_enrolled: rest.sibling_enrolled === true,
    employer_partner: rest.employer_partner === true,
    priority_score: Number(rest.priority_score ?? 0),
    firstname: kid?.firstname,
    lastname: kid?.lastname,
    date_of_birth: kid?.date_of_birth ?? null,
    family_id: kid?.family_id ?? null,
    family_name: one(kid?.families)?.name ?? null,
    kid_status: kid?.status ?? null,
    class_name: one(waitlisted_class)?.name ?? null,
    location_name: one(locations)?.name ?? null,
  }
}

export const WaitlistRepository = {
  async list(tenantId: string, filter: { classId?: string; stages?: readonly WaitlistStage[] } = {}): Promise<WaitlistEntry[]> {
    let query = supabaseAdmin.from("waitlists").select(JOINED).eq("tenant_id", tenantId)
    if (filter.classId) query = query.eq("class_id", filter.classId)
    if (filter.stages) query = query.in("stage", [...filter.stages])
    const { data, error } = await query.order("created_at", { ascending: true })
    if (error) throw new Error(error.message)
    return ((data ?? []) as unknown as JoinedRow[]).map(toEntry)
  },

  async findById(tenantId: string, id: string): Promise<WaitlistEntry | null> {
    const { data, error } = await supabaseAdmin.from("waitlists").select(JOINED).eq("tenant_id", tenantId).eq("id", id).maybeSingle()
    if (error) throw new Error(error.message)
    return data ? toEntry(data as unknown as JoinedRow) : null
  },

  /** Open pipeline rows of one child (to move them along when its contract is sent / signed). */
  async openForKid(tenantId: string, kidId: string, stages: readonly WaitlistStage[]): Promise<{ id: string; stage: WaitlistStage }[]> {
    const { data, error } = await supabaseAdmin
      .from("waitlists").select("id, stage").eq("tenant_id", tenantId).eq("kid_id", kidId).in("stage", [...stages])
    if (error) throw new Error(error.message)
    return (data ?? []) as { id: string; stage: WaitlistStage }[]
  },

  async insert(row: WaitlistInsert): Promise<string> {
    const { data, error } = await supabaseAdmin.from("waitlists").insert([row]).select("id").single()
    if (error) throw new Error(error.message)
    return data.id as string
  },

  async update(tenantId: string, id: string, patch: Partial<WaitlistRow>): Promise<boolean> {
    const { data, error } = await supabaseAdmin
      .from("waitlists").update({ ...patch, updated_at: new Date().toISOString() }).eq("tenant_id", tenantId).eq("id", id).select("id")
    if (error) throw new Error(error.message)
    return (data ?? []).length > 0
  },

  /** Moves the row only if it is still in `from` (two people dragging the same card). */
  async updateStageIf(tenantId: string, id: string, from: WaitlistStage, patch: Partial<WaitlistRow>): Promise<boolean> {
    const { data, error } = await supabaseAdmin
      .from("waitlists").update({ ...patch, updated_at: new Date().toISOString() })
      .eq("tenant_id", tenantId).eq("id", id).eq("stage", from).select("id")
    if (error) throw new Error(error.message)
    return (data ?? []).length > 0
  },

  async delete(id: string, tenantId: string): Promise<void> {
    const { error } = await supabaseAdmin.from("waitlists").delete().eq("id", id).eq("tenant_id", tenantId)
    if (error) throw new Error(error.message)
  },

  // ── Lookups ─────────────────────────────────────────────────────────────────────────────────

  async kid(tenantId: string, kidId: string): Promise<{ id: string; firstname: string; lastname: string; family_id: string | null; class_id: string | null } | null> {
    const { data, error } = await supabaseAdmin
      .from("kids").select("id, firstname, lastname, family_id, class_id").eq("tenant_id", tenantId).eq("id", kidId).maybeSingle()
    if (error) throw new Error(error.message)
    return data
  },

  async classInTenant(tenantId: string, classId: string): Promise<boolean> {
    const { data, error } = await supabaseAdmin.from("classes").select("id").eq("tenant_id", tenantId).eq("id", classId).maybeSingle()
    if (error) throw new Error(error.message)
    return !!data
  },

  async locationInTenant(tenantId: string, locationId: string): Promise<boolean> {
    const { data, error } = await supabaseAdmin.from("locations").select("id").eq("tenant_id", tenantId).eq("id", locationId).maybeSingle()
    if (error) throw new Error(error.message)
    return !!data
  },

  /** Another child of the family currently in a class. */
  async familyHasEnrolledSibling(tenantId: string, familyId: string, kidId: string): Promise<boolean> {
    const { data, error } = await supabaseAdmin
      .from("kids").select("id").eq("tenant_id", tenantId).eq("family_id", familyId).neq("id", kidId).eq("status", "enrolled")
      .not("class_id", "is", null).limit(1)
    if (error) throw new Error(error.message)
    return (data ?? []).length > 0
  },

  /** New prospect family ('Prospect') + child ('prospect') + optional guardian. */
  async createProspect(tenantId: string, p: {
    family_name: string; kid_firstname: string; kid_lastname: string; kid_date_of_birth: string
    guardian?: { firstname: string; lastname: string; email: string | null; phone_number: string | null }
  }): Promise<{ kidId: string; familyId: string }> {
    const { data: fam, error: famErr } = await supabaseAdmin
      .from("families").insert({ name: p.family_name, status: "Prospect", plan: "Full-time", balance: 0, tenant_id: tenantId })
      .select("id").single()
    if (famErr) throw new Error(famErr.message)
    const { data: kid, error: kidErr } = await supabaseAdmin
      .from("kids").insert({
        family_id: fam.id, firstname: p.kid_firstname, lastname: p.kid_lastname, date_of_birth: p.kid_date_of_birth,
        gender: "Other", personal_number: null, class_id: null, status: "prospect", tenant_id: tenantId,
      }).select("id").single()
    if (kidErr) throw new Error(kidErr.message)
    if (p.guardian) {
      const { error: parentErr } = await supabaseAdmin.from("parents").insert({
        family_id: fam.id, firstname: p.guardian.firstname, lastname: p.guardian.lastname, email: p.guardian.email,
        phone_number: p.guardian.phone_number, is_active: true, pick_up: true, tenant_id: tenantId,
      })
      if (parentErr) throw new Error(parentErr.message)
    }
    return { kidId: kid.id as string, familyId: fam.id as string }
  },

  // Waitlist rows for this family's kids where the kid's actual class_id
  // no longer matches the class they're still listed as waiting for —
  // i.e. they got enrolled somewhere (else) after being waitlisted.
  async findClassTransfersForFamily(tenantId: string, familyId: string): Promise<ClassTransferEvent[]> {
    const { data, error } = await supabaseAdmin
      .from("waitlists")
      .select(`
        id,
        created_at,
        class_id,
        kids!inner ( id, firstname, lastname, class_id, family_id ),
        waitlisted_class:classes ( name )
      `)
      .eq("tenant_id", tenantId)
      .eq("kids.family_id", familyId)
      .not("class_id", "is", null)
    if (error) throw new Error(error.message)

    type Row = {
      id: string
      created_at: string
      class_id: string
      kids: One<{ id: string; firstname: string; lastname: string; class_id: string | null }>
      waitlisted_class: One<{ name: string }>
    }

    const normalized = ((data ?? []) as unknown as Row[]).map((row) => ({
      id: row.id, created_at: row.created_at, class_id: row.class_id, kid: one(row.kids), waitlistedClass: one(row.waitlisted_class),
    }))

    const transferred = normalized.filter((row) => row.kid?.class_id && row.kid.class_id !== row.class_id)
    if (transferred.length === 0) return []

    const currentClassIds = [...new Set(transferred.map((row) => row.kid!.class_id as string))]
    const { data: currentClasses, error: classError } = await supabaseAdmin
      .from("classes").select("id, name").eq("tenant_id", tenantId).in("id", currentClassIds)
    if (classError) throw new Error(classError.message)
    const currentClassName = new Map((currentClasses ?? []).map((c) => [c.id, c.name]))

    return transferred.map((row) => ({
      waitlist_id:           row.id,
      kid_id:                row.kid!.id,
      kid_name:              `${row.kid!.firstname} ${row.kid!.lastname}`,
      waitlisted_class_id:   row.class_id,
      waitlisted_class_name: row.waitlistedClass?.name ?? "Unknown class",
      current_class_id:      row.kid!.class_id as string,
      current_class_name:    currentClassName.get(row.kid!.class_id as string) ?? "Unknown class",
      waitlisted_at:         row.created_at,
    }))
  },
}
