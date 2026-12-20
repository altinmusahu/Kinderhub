import { supabaseAdmin } from "@/lib/supabase-admin"
import { addDays, localToUtc } from "@/lib/zurich-time"
import type { IncidentSeverity, IncidentType } from "../incidents/incidents.types"

// Every query is scoped by tenant_id (application-layer tenant isolation).

export type StaffRef = { id: string; name: string; role_id: string | null; is_active: boolean }

export const SupervisionRepository = {
  async location(tenantId: string, id: string): Promise<{ id: string; name: string; licensed_places: number | null } | null> {
    const { data, error } = await supabaseAdmin.from("locations").select("id, name, licensed_places")
      .eq("tenant_id", tenantId).eq("id", id).maybeSingle()
    if (error) throw new Error(error.message)
    return data ? { ...data, licensed_places: data.licensed_places === null ? null : Number(data.licensed_places) } : null
  },

  /** Lead and assistant of the location's classes. */
  async classStaff(tenantId: string, locationId: string): Promise<string[]> {
    const { data, error } = await supabaseAdmin.from("classes").select("lead_user_id, assistant_user_id")
      .eq("tenant_id", tenantId).eq("location_id", locationId)
    if (error) throw new Error(error.message)
    return (data ?? []).flatMap((c) => [c.lead_user_id, c.assistant_user_id]).filter((id): id is string => !!id)
  },

  async users(tenantId: string, ids: string[]): Promise<StaffRef[]> {
    const out: StaffRef[] = []
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await supabaseAdmin.from("users").select("id, name, lastname, role_id, is_active")
        .eq("tenant_id", tenantId).in("id", ids.slice(i, i + 100))
      if (error) throw new Error(error.message)
      for (const u of data ?? []) {
        out.push({ id: u.id, name: `${u.name ?? ""} ${u.lastname ?? ""}`.trim() || "—", role_id: u.role_id ?? null, is_active: u.is_active !== false })
      }
    }
    return out
  },

  /** Type and severity only (no child, no text) of reported incidents of these classes in [from, to] (Zurich days). */
  async incidents(tenantId: string, classIds: string[], from: string, to: string): Promise<{ incident_type: IncidentType; severity: IncidentSeverity }[]> {
    if (!classIds.length) return []
    const { data, error } = await supabaseAdmin.from("incidents").select("incident_type, severity")
      .eq("tenant_id", tenantId).in("class_id", classIds).neq("status", "draft")
      .gte("occurred_at", localToUtc(from, "00:00").toISOString())
      .lt("occurred_at", localToUtc(addDays(to, 1), "00:00").toISOString())
    if (error) throw new Error(error.message)
    return (data ?? []) as { incident_type: IncidentType; severity: IncidentSeverity }[]
  },
}
