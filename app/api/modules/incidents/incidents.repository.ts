import { supabaseAdmin } from "@/lib/supabase-admin"
import type { Incident, IncidentStatus } from "./incidents.types"
import { normaliseIncidentType, normaliseSeverity } from "./incidents.validation"

// Explicit list, never "*". Names (reporter, reviewer, parent) are looked up separately: there
// are two FKs from incidents to users, so an unnamed users(...) embed would be ambiguous.
const COLUMNS = `
  id, tenant_id, kid_id, class_id, reported_by, incident_type, severity, status, occurred_at,
  location_text, description, action_taken, first_aid_given, witnesses_text, parent_notified,
  notified_at, notified_method, reviewed_by, reviewed_at, parent_ack_at, parent_ack_by_parent_id,
  parent_ack_comment, follow_up_needed, follow_up_notes, created_at, updated_at,
  kids ( firstname, lastname )
`
const BUCKET = "documents"
const SIGNED_URL_TTL = 60 * 60

type Raw = Omit<Incident, "incident_type" | "severity" | "status"> & {
  incident_type: string; severity: string; status: string | null
  kids?: { firstname: string; lastname: string } | { firstname: string; lastname: string }[] | null
}
export type IncidentRow = Incident & { kid_name: string | null }

const STATUSES = new Set(["draft", "submitted", "reviewed", "acknowledged", "closed"])

export function toIncident(raw: Raw): IncidentRow {
  const { kids, ...r } = raw
  const kid = Array.isArray(kids) ? kids[0] : kids
  return {
    ...r,
    incident_type: normaliseIncidentType(r.incident_type),
    severity: normaliseSeverity(r.severity),
    status: (r.status && STATUSES.has(r.status) ? r.status : "submitted") as IncidentStatus,
    occurred_at: r.occurred_at ?? r.created_at,
    follow_up_needed: r.follow_up_needed === true,
    parent_notified: r.parent_notified === true,
    kid_name: kid ? `${kid.firstname} ${kid.lastname}` : null,
  }
}

export type IncidentInsert = Omit<Incident, "id" | "created_at" | "updated_at" | "reviewed_by" | "reviewed_at" |
  "parent_ack_at" | "parent_ack_by_parent_id" | "parent_ack_comment" | "notified_at" | "notified_method" | "parent_notified">

export const IncidentsRepository = {
  async findByClass(tenantId: string, classId: string): Promise<IncidentRow[]> {
    const { data, error } = await supabaseAdmin
      .from("incidents").select(COLUMNS)
      .eq("tenant_id", tenantId).eq("class_id", classId)
      .order("occurred_at", { ascending: false })
    if (error) throw new Error(error.message)
    return ((data ?? []) as unknown as Raw[]).map(toIncident)
  },

  async findByKid(tenantId: string, kidId: string): Promise<IncidentRow[]> {
    const { data, error } = await supabaseAdmin
      .from("incidents").select(COLUMNS)
      .eq("tenant_id", tenantId).eq("kid_id", kidId)
      .order("occurred_at", { ascending: false })
    if (error) throw new Error(error.message)
    return ((data ?? []) as unknown as Raw[]).map(toIncident)
  },

  async findById(tenantId: string, id: string): Promise<IncidentRow | null> {
    const { data, error } = await supabaseAdmin
      .from("incidents").select(COLUMNS).eq("tenant_id", tenantId).eq("id", id).maybeSingle()
    if (error) throw new Error(error.message)
    return data ? toIncident(data as unknown as Raw) : null
  },

  async insert(row: IncidentInsert): Promise<IncidentRow> {
    const { data, error } = await supabaseAdmin
      .from("incidents")
      .insert([{ ...row, parent_notified: false, notified_at: null, updated_at: new Date().toISOString() }])
      .select(COLUMNS).single()
    if (error) throw new Error(error.message)
    return toIncident(data as unknown as Raw)
  },

  /**
   * Updates only while the incident is in one of `fromStatuses` (checked in the same UPDATE, so
   * two concurrent transitions can't both succeed). Returns null when nothing matched.
   */
  async updateIfStatus(tenantId: string, id: string, fromStatuses: readonly IncidentStatus[], patch: Partial<Incident>): Promise<IncidentRow | null> {
    const { data, error } = await supabaseAdmin
      .from("incidents")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("tenant_id", tenantId).eq("id", id).in("status", [...fromStatuses])
      .select(COLUMNS).maybeSingle()
    if (error) throw new Error(error.message)
    return data ? toIncident(data as unknown as Raw) : null
  },

  async deleteIfStatus(tenantId: string, id: string, fromStatuses: readonly IncidentStatus[]): Promise<boolean> {
    const { data, error } = await supabaseAdmin
      .from("incidents").delete()
      .eq("tenant_id", tenantId).eq("id", id).in("status", [...fromStatuses])
      .select("id")
    if (error) throw new Error(error.message)
    return (data ?? []).length > 0
  },

  async userNames(tenantId: string, ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter(Boolean))]
    if (unique.length === 0) return new Map()
    const { data, error } = await supabaseAdmin.from("users").select("id, name, lastname").eq("tenant_id", tenantId).in("id", unique)
    if (error) throw new Error(error.message)
    return new Map((data ?? []).map((u) => [u.id as string, `${u.name} ${u.lastname}`]))
  },

  async parentNames(tenantId: string, ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter(Boolean))]
    if (unique.length === 0) return new Map()
    const { data, error } = await supabaseAdmin.from("parents").select("id, firstname, lastname").eq("tenant_id", tenantId).in("id", unique)
    if (error) throw new Error(error.message)
    return new Map((data ?? []).map((p) => [p.id as string, `${p.firstname} ${p.lastname}`]))
  },

  async kid(tenantId: string, kidId: string): Promise<{ id: string; firstname: string; lastname: string; family_id: string | null; class_id: string | null } | null> {
    const { data, error } = await supabaseAdmin
      .from("kids").select("id, firstname, lastname, family_id, class_id").eq("tenant_id", tenantId).eq("id", kidId).maybeSingle()
    if (error) throw new Error(error.message)
    return data
  },

  /** A guardian of the child's family, in the tenant. */
  async guardian(tenantId: string, parentId: string, familyId: string | null): Promise<{ id: string; firstname: string; lastname: string; email: string | null } | null> {
    if (!familyId) return null
    const { data, error } = await supabaseAdmin
      .from("parents").select("id, firstname, lastname, email")
      .eq("tenant_id", tenantId).eq("id", parentId).eq("family_id", familyId).maybeSingle()
    if (error) throw new Error(error.message)
    return data
  },

  /** The tenant's Owner and Admin system roles: who reviews serious / health-critical incidents. */
  async escalationRoleIds(tenantId: string): Promise<string[]> {
    const { data, error } = await supabaseAdmin
      .from("roles").select("id, name, is_system, is_owner_role").eq("tenant_id", tenantId).eq("is_system", true)
    if (error) throw new Error(error.message)
    return (data ?? []).filter((r) => r.is_owner_role === true || r.name === "Admin").map((r) => r.id as string)
  },

  async tenantName(tenantId: string): Promise<string | null> {
    const { data, error } = await supabaseAdmin.from("tenants").select("name").eq("id", tenantId).maybeSingle()
    if (error) throw new Error(error.message)
    return (data?.name as string | undefined) ?? null
  },

  // Attachments: documents rows with entity_type 'incident' and no kid/family/class subject, so
  // they never show in the general, child or class document lists (they follow incident access).
  attachments: {
    async list(tenantId: string, incidentId: string): Promise<{ id: string; file_url: string; created_at: string }[]> {
      const { data, error } = await supabaseAdmin
        .from("documents").select("id, file_url, created_at")
        .eq("tenant_id", tenantId).eq("entity_type", "incident").eq("entity_id", incidentId)
        .order("created_at", { ascending: true })
      if (error) throw new Error(error.message)
      return data ?? []
    },
    async find(tenantId: string, incidentId: string, documentId: string): Promise<{ id: string; file_url: string } | null> {
      const { data, error } = await supabaseAdmin
        .from("documents").select("id, file_url")
        .eq("tenant_id", tenantId).eq("entity_type", "incident").eq("entity_id", incidentId).eq("id", documentId).maybeSingle()
      if (error) throw new Error(error.message)
      return data
    },
    async upload(path: string, file: File): Promise<void> {
      const { error } = await supabaseAdmin.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false })
      if (error) throw new Error(error.message)
    },
    async insert(tenantId: string, incidentId: string, path: string): Promise<{ id: string; file_url: string; created_at: string }> {
      const { data, error } = await supabaseAdmin
        .from("documents")
        .insert([{ tenant_id: tenantId, file_url: path, entity_type: "incident", entity_id: incidentId,
          kid_id: null, user_id: null, family_id: null, parent_id: null, class_id: null, category: null }])
        .select("id, file_url, created_at").single()
      if (error) throw new Error(error.message)
      return data
    },
    async remove(tenantId: string, documentId: string, path: string): Promise<void> {
      const { error } = await supabaseAdmin.from("documents").delete().eq("tenant_id", tenantId).eq("id", documentId)
      if (error) throw new Error(error.message)
      await supabaseAdmin.storage.from(BUCKET).remove([path])
    },
    async removeFile(path: string): Promise<void> {
      await supabaseAdmin.storage.from(BUCKET).remove([path])
    },
    async signedUrls(paths: string[]): Promise<(string | null)[]> {
      if (paths.length === 0) return []
      const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUrls(paths, SIGNED_URL_TTL)
      if (error) throw new Error(error.message)
      return (data ?? []).map((d) => d.signedUrl ?? null)
    },
  },
}
