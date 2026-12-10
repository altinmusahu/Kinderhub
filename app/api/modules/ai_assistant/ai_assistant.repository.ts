import { supabaseAdmin } from "@/lib/supabase-admin"
import { RESOURCES, type PermissionLevel, type ResourceKey } from "@/lib/permissions/resources"
import type {
  AiConversation, AiFeedback, AiHistoryMessage, AiMessage, CreateAiMessageDto,
  KnowledgeQuestionCount, UserRoleContext,
} from "./ai_assistant.types"

const PAGE_SIZE = 1000

export const AiAssistantRepository = {
  // ── Conversations ──────────────────────────────────────────────────────────
  async createConversation(tenantId: string, userId: string): Promise<AiConversation> {
    const { data, error } = await supabaseAdmin
      .from("ai_conversations")
      .insert([{ tenant_id: tenantId, user_id: userId }])
      .select()
      .single()
    if (error) throw new Error(error.message)
    return data
  },

  // Tenant- AND owner-scoped: a user can only continue their own conversations.
  async findConversation(id: string, tenantId: string, userId: string): Promise<AiConversation | null> {
    const { data, error } = await supabaseAdmin
      .from("ai_conversations")
      .select("*")
      .eq("id", id)
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    return data
  },

  async touchConversation(id: string, tenantId: string): Promise<void> {
    const { error } = await supabaseAdmin
      .from("ai_conversations")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("tenant_id", tenantId)
    if (error) throw new Error(error.message)
  },

  // ── Messages ───────────────────────────────────────────────────────────────
  async insertMessage(payload: CreateAiMessageDto): Promise<AiMessage> {
    const { data, error } = await supabaseAdmin
      .from("ai_messages")
      .insert([payload])
      .select()
      .single()
    if (error) throw new Error(error.message)
    return data
  },

  // Last `limit` messages, returned oldest → newest.
  async findRecentMessages(conversationId: string, tenantId: string, limit: number): Promise<AiHistoryMessage[]> {
    const { data, error } = await supabaseAdmin
      .from("ai_messages")
      .select("role, content, created_at")
      .eq("conversation_id", conversationId)
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(limit)
    if (error) throw new Error(error.message)
    return (data ?? []).reverse().map(({ role, content }) => ({ role, content }))
  },

  async countUserMessagesSince(tenantId: string, since: Date): Promise<number> {
    const { count, error } = await supabaseAdmin
      .from("ai_messages")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("role", "user")
      .gte("created_at", since.toISOString())
    if (error) throw new Error(error.message)
    return count ?? 0
  },

  async countUserMessagesByUserSince(tenantId: string, userId: string, since: Date): Promise<number> {
    const { count, error } = await supabaseAdmin
      .from("ai_messages")
      .select("id, ai_conversations!inner(user_id)", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("role", "user")
      .eq("ai_conversations.user_id", userId)
      .gte("created_at", since.toISOString())
    if (error) throw new Error(error.message)
    return count ?? 0
  },

  // Returns the message only if it belongs to the tenant AND to a conversation of this user.
  async findOwnedAssistantMessage(id: string, tenantId: string, userId: string): Promise<Pick<AiMessage, "id" | "role"> | null> {
    const { data, error } = await supabaseAdmin
      .from("ai_messages")
      .select("id, role, ai_conversations!inner(user_id)")
      .eq("id", id)
      .eq("tenant_id", tenantId)
      .eq("ai_conversations.user_id", userId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    return data ? { id: data.id, role: data.role } : null
  },

  async updateFeedback(id: string, tenantId: string, feedback: AiFeedback, comment: string | null): Promise<void> {
    const { error } = await supabaseAdmin
      .from("ai_messages")
      .update({ feedback, feedback_comment: comment })
      .eq("id", id)
      .eq("tenant_id", tenantId)
    if (error) throw new Error(error.message)
  },

  // How many answered questions referenced each knowledge entry since `since`
  // (optionally for one tenant). Use it to see which coming-soon features people ask about most.
  // One assistant message = one answered question; its knowledge_ids are de-duplicated.
  async countQuestionsByKnowledgeId(tenantId: string | undefined, since: Date): Promise<KnowledgeQuestionCount[]> {
    const counts = new Map<string, number>()
    for (let from = 0; ; from += PAGE_SIZE) {
      let query = supabaseAdmin
        .from("ai_messages")
        .select("knowledge_ids")
        .eq("role", "assistant")
        .not("knowledge_ids", "is", null)
        .gte("created_at", since.toISOString())
        .order("created_at", { ascending: true })
        .range(from, from + PAGE_SIZE - 1)
      if (tenantId) query = query.eq("tenant_id", tenantId)
      const { data, error } = await query
      if (error) throw new Error(error.message)
      for (const row of data ?? []) {
        for (const id of new Set<string>(row.knowledge_ids ?? [])) counts.set(id, (counts.get(id) ?? 0) + 1)
      }
      if (!data || data.length < PAGE_SIZE) break
    }
    return [...counts.entries()]
      .map(([knowledge_id, count]) => ({ knowledge_id, count }))
      .sort((a, b) => b.count - a.count || a.knowledge_id.localeCompare(b.knowledge_id))
  },

  // ── Context lookups (read-only, tenant-scoped) ─────────────────────────────
  async findPlanCode(tenantId: string): Promise<string | null> {
    const { data, error } = await supabaseAdmin
      .from("tenant_subscriptions")
      .select("plan_id, created_at, subscription_plans ( code )")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (error) throw new Error(error.message)
    const plan = data?.subscription_plans as { code: string } | { code: string }[] | null | undefined
    const code = Array.isArray(plan) ? plan[0]?.code : plan?.code
    return code ?? null
  },

  async findUserRoleContext(tenantId: string, userId: string): Promise<UserRoleContext> {
    const levels = Object.fromEntries(RESOURCES.map((r) => [r.key, "none" as PermissionLevel])) as Record<ResourceKey, PermissionLevel>

    const { data: user, error: userError } = await supabaseAdmin
      .from("users")
      .select("role_id, assigned_role:roles!users_role_id_fkey ( name )")
      .eq("id", userId)
      .eq("tenant_id", tenantId)
      .maybeSingle()
    if (userError) throw new Error(userError.message)
    if (!user?.role_id) return { roleName: null, levels }

    const role = user.assigned_role as { name: string } | { name: string }[] | null
    const roleName = (Array.isArray(role) ? role[0]?.name : role?.name) ?? null

    const { data: perms, error: permError } = await supabaseAdmin
      .from("role_permissions")
      .select("resource, level")
      .eq("role_id", user.role_id)
    if (permError) throw new Error(permError.message)
    for (const row of perms ?? []) {
      if (row.resource in levels) levels[row.resource as ResourceKey] = row.level as PermissionLevel
    }
    return { roleName, levels }
  },

  async staffExists(tenantId: string, staffId: string): Promise<boolean> {
    const { data, error } = await supabaseAdmin
      .from("users")
      .select("id")
      .eq("id", staffId)
      .eq("tenant_id", tenantId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    return !!data
  },
}
