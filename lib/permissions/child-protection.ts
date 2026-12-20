import { supabaseAdmin } from "@/lib/supabase-admin"
import type { SessionPayload } from "@/lib/auth"
import { leadsSettingSchema } from "@/lib/child-protection"

// Resource "child_protection" is NOT granted through roles: role_permissions always holds "none"
// for it (DB check role_permissions_child_protection_none), and can() / getMyPermissionLevel()
// resolve it here. Access = an active user of the tenant who is
//   - on the Owner role (roles.is_owner_role), or
//   - listed in tenant_settings 'child_protection.leads'.
// Admins, teachers and every other role have no access unless named as a lead.

export type ChildProtectionAccess = { allowed: boolean; isOwner: boolean; isLead: boolean }

const NONE: ChildProtectionAccess = { allowed: false, isOwner: false, isLead: false }

type UserRow = { id: string; is_active: boolean | null; role: { is_owner_role: boolean | null } | { is_owner_role: boolean | null }[] | null }

export async function childProtectionAccess(session: Pick<SessionPayload, "sub" | "tenant_id">): Promise<ChildProtectionAccess> {
  if (!session?.sub || !session.tenant_id) return NONE
  const [{ data: user, error: userError }, { data: setting, error: settingError }] = await Promise.all([
    supabaseAdmin
      .from("users")
      .select("id, is_active, role:roles!users_role_id_fkey ( is_owner_role )")
      .eq("id", session.sub)
      .eq("tenant_id", session.tenant_id)
      .maybeSingle(),
    supabaseAdmin
      .from("tenant_settings")
      .select("value")
      .eq("tenant_id", session.tenant_id)
      .eq("key", "child_protection.leads")
      .maybeSingle(),
  ])
  if (userError) throw new Error(userError.message)
  if (settingError) throw new Error(settingError.message)
  const u = user as UserRow | null
  if (!u || u.is_active === false) return NONE
  const role = Array.isArray(u.role) ? u.role[0] ?? null : u.role
  const isOwner = role?.is_owner_role === true
  const leads = leadsSettingSchema.safeParse((setting as { value?: unknown } | null)?.value)
  const isLead = leads.success && leads.data.user_ids.includes(session.sub)
  return { allowed: isOwner || isLead, isOwner, isLead }
}

/** True for the Owner and the named leads only. */
export async function isChildProtectionLead(session: Pick<SessionPayload, "sub" | "tenant_id">): Promise<boolean> {
  return (await childProtectionAccess(session)).allowed
}

/** Only the Owner may name or remove leads (an Admin must not be able to add themselves). */
export async function isTenantOwner(session: Pick<SessionPayload, "sub" | "tenant_id">): Promise<boolean> {
  return (await childProtectionAccess(session)).isOwner
}
