import { supabaseAdmin } from "@/lib/supabase-admin"
import type { ParentActionToken } from "./parent_action_tokens.types"

// token_hash is written but never selected back.
const COLUMNS = "id, tenant_id, parent_id, purpose, entity_type, entity_id, expires_at, used_at, used_ip, used_user_agent, created_at"

export const ParentActionTokensRepository = {
  async insert(row: Omit<ParentActionToken, "id" | "used_at" | "used_ip" | "used_user_agent" | "created_at"> & { token_hash: string }): Promise<ParentActionToken> {
    const { data, error } = await supabaseAdmin.from("parent_action_tokens").insert([row]).select(COLUMNS).single()
    if (error) throw new Error(error.message)
    return data as ParentActionToken
  },

  /**
   * The one lookup not scoped by tenant: a public link carries no session, the token IS the
   * credential. Everything done afterwards uses the row's tenant_id.
   */
  async findByHash(tokenHash: string): Promise<ParentActionToken | null> {
    const { data, error } = await supabaseAdmin
      .from("parent_action_tokens").select(COLUMNS).eq("token_hash", tokenHash).maybeSingle()
    if (error) throw new Error(error.message)
    return (data as ParentActionToken | null) ?? null
  },

  /**
   * Single use, atomically: only an unused, unexpired row is updated, so two concurrent requests
   * can't both consume it. Returns null when nothing was updated.
   */
  async markUsed(tokenHash: string, nowIso: string, ip: string | null, userAgent: string | null): Promise<ParentActionToken | null> {
    const { data, error } = await supabaseAdmin
      .from("parent_action_tokens")
      .update({ used_at: nowIso, used_ip: ip, used_user_agent: userAgent })
      .eq("token_hash", tokenHash)
      .is("used_at", null)
      .gt("expires_at", nowIso)
      .select(COLUMNS)
      .maybeSingle()
    if (error) throw new Error(error.message)
    return (data as ParentActionToken | null) ?? null
  },

  async parentInTenant(tenantId: string, parentId: string): Promise<boolean> {
    const { data, error } = await supabaseAdmin
      .from("parents").select("id").eq("tenant_id", tenantId).eq("id", parentId).maybeSingle()
    if (error) throw new Error(error.message)
    return !!data
  },
}
