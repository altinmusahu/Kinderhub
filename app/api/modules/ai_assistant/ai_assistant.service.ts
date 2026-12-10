import { AiAssistantRepository } from "./ai_assistant.repository"
import { UserService } from "@/app/api/modules/user/user.service"
import { getKnowledgeEntry, isComingSoon } from "@/lib/assistant/knowledge"
import { levelAllows, toLink, type AssistantLink } from "@/lib/assistant/links"
import {
  DEFAULT_PLAN_CODE, MONTHLY_QUESTION_LIMITS, RATE_LIMIT_PER_MINUTE,
} from "@/lib/assistant/config"
import type { PermissionLevel, ResourceKey } from "@/lib/permissions/resources"
import type {
  AiConversation, AiFeedback, AiHistoryMessage, AiMessage, CreateAiMessageDto,
  KnowledgeQuestionCount, StaffMatch, UserRoleContext,
} from "./ai_assistant.types"

export class AssistantQuotaError extends Error {
  constructor(public limit: number) { super("Monthly assistant quota reached") }
}
export class AssistantRateLimitError extends Error {
  constructor() { super("Too many assistant requests") }
}
export class AssistantNotFoundError extends Error {
  constructor(what = "Conversation") { super(`${what} not found`) }
}

export const MAX_STAFF_MATCHES = 5

export function getMonthlyLimit(planCode: string | null): number | null {
  const code = (planCode ?? DEFAULT_PLAN_CODE).toLowerCase()
  return code in MONTHLY_QUESTION_LIMITS ? MONTHLY_QUESTION_LIMITS[code] : MONTHLY_QUESTION_LIMITS[DEFAULT_PLAN_CODE]
}

export function startOfMonthUtc(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
}

// Lower-case and strip diacritics so "Arbën", "arben" and "ARBEN" all match.
export function normalizeName(s: string): string {
  return s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim()
}

// Every token of the query must prefix-match some token of the full name.
export function nameMatches(query: string, fullName: string): boolean {
  const q = normalizeName(query).split(" ").filter(Boolean)
  const n = normalizeName(fullName).split(" ").filter(Boolean)
  return q.length > 0 && q.every((qt) => n.some((nt) => nt.startsWith(qt)))
}

export type StaffLookupResult =
  | { permitted: false; matches: [] }
  | { permitted: true; matches: StaffMatch[] }

export type ShowLinkResult =
  | { ok: true; link: AssistantLink }
  | { ok: false; reason: "unknown_entry" | "coming_soon" | "staff_not_found" | "not_permitted" }

export const AiAssistantService = {
  async assertWithinQuota(tenantId: string, now = new Date()): Promise<void> {
    const limit = getMonthlyLimit(await AiAssistantRepository.findPlanCode(tenantId))
    if (limit === null) return
    const used = await AiAssistantRepository.countUserMessagesSince(tenantId, startOfMonthUtc(now))
    if (used >= limit) throw new AssistantQuotaError(limit)
  },

  async assertWithinRateLimit(tenantId: string, userId: string, now = new Date()): Promise<void> {
    const since = new Date(now.getTime() - 60_000)
    const recent = await AiAssistantRepository.countUserMessagesByUserSince(tenantId, userId, since)
    if (recent >= RATE_LIMIT_PER_MINUTE) throw new AssistantRateLimitError()
  },

  async getOrCreateConversation(tenantId: string, userId: string, conversationId?: string): Promise<AiConversation> {
    if (!conversationId) return AiAssistantRepository.createConversation(tenantId, userId)
    const conversation = await AiAssistantRepository.findConversation(conversationId, tenantId, userId)
    if (!conversation) throw new AssistantNotFoundError()
    return conversation
  },

  getHistory(conversationId: string, tenantId: string, limit: number): Promise<AiHistoryMessage[]> {
    return AiAssistantRepository.findRecentMessages(conversationId, tenantId, limit)
  },

  getUserRoleContext(tenantId: string, userId: string): Promise<UserRoleContext> {
    return AiAssistantRepository.findUserRoleContext(tenantId, userId)
  },

  async saveMessage(payload: CreateAiMessageDto): Promise<AiMessage> {
    const message = await AiAssistantRepository.insertMessage(payload)
    await AiAssistantRepository.touchConversation(payload.conversation_id, payload.tenant_id)
    return message
  },

  // find_staff_member tool. Returns id, display name and position ONLY — never salary, email,
  // phone or anything else, even though the underlying query loads more.
  async findStaffMembers(tenantId: string, userId: string, staffLevel: PermissionLevel, name: string): Promise<StaffLookupResult> {
    if (staffLevel === "none") return { permitted: false, matches: [] }

    const users = await UserService.getUsersWithWorkTrackingAndDepartment(tenantId)
    const visible = staffLevel === "own_only" ? users.filter((u) => u.id === userId) : users
    const matches = visible
      .filter((u) => nameMatches(name, `${u.name ?? ""} ${u.lastname ?? ""}`))
      .slice(0, MAX_STAFF_MATCHES)
      .map((u) => ({
        id: u.id,
        display_name: `${u.name ?? ""} ${u.lastname ?? ""}`.trim(),
        position: u.position_name ?? null,
      }))
    return { permitted: true, matches }
  },

  // show_link tool. Validates the entry, that the staff id belongs to the tenant, and that the
  // user's role allows the entry's action before a link is ever rendered.
  async resolveShowLink(
    tenantId: string,
    userId: string,
    levels: Record<ResourceKey, PermissionLevel>,
    knowledgeId: string,
    staffId: string | null,
  ): Promise<ShowLinkResult> {
    const entry = getKnowledgeEntry(knowledgeId)
    if (!entry) return { ok: false, reason: "unknown_entry" }
    if (isComingSoon(entry)) return { ok: false, reason: "coming_soon" }

    const wantsStaff = entry.pathParams?.includes("staffId") ?? false
    const usableStaffId = wantsStaff && staffId ? staffId : null
    if (usableStaffId && !(await AiAssistantRepository.staffExists(tenantId, usableStaffId))) {
      return { ok: false, reason: "staff_not_found" }
    }

    if (entry.permission) {
      const { resource, authority } = entry.permission
      // own_only on staff is record-specific: only the user's own profile is "owned".
      const ownsTarget = resource === "staff" && usableStaffId ? usableStaffId === userId : undefined
      if (!levelAllows(levels[resource] ?? "none", authority, ownsTarget)) {
        return { ok: false, reason: "not_permitted" }
      }
    }

    return { ok: true, link: toLink(entry, usableStaffId ? { staffId: usableStaffId } : {}) }
  },

  async recordFeedback(messageId: string, tenantId: string, userId: string, feedback: AiFeedback, comment?: string): Promise<void> {
    const message = await AiAssistantRepository.findOwnedAssistantMessage(messageId, tenantId, userId)
    if (!message || message.role !== "assistant") throw new AssistantNotFoundError("Message")
    await AiAssistantRepository.updateFeedback(messageId, tenantId, feedback, comment?.trim() || null)
  },

  countQuestionsByKnowledgeId(tenantId: string | undefined, since: Date): Promise<KnowledgeQuestionCount[]> {
    return AiAssistantRepository.countQuestionsByKnowledgeId(tenantId, since)
  },
}
