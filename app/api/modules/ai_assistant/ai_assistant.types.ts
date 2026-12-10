import type { AssistantLink } from "@/lib/assistant/links"
import type { PermissionLevel, ResourceKey } from "@/lib/permissions/resources"

export type AiMessageRole = "user" | "assistant"
export type AiFeedback = "up" | "down"

export type AiConversation = {
  id: string
  tenant_id: string
  user_id: string
  created_at: string
  updated_at: string | null
}

export type AiMessage = {
  id: string
  tenant_id: string
  conversation_id: string
  role: AiMessageRole
  content: string
  knowledge_ids: string[] | null
  links: AssistantLink[] | null
  redacted_count: number
  feedback: AiFeedback | null
  feedback_comment: string | null
  input_tokens: number | null
  output_tokens: number | null
  cache_read_tokens: number | null
  cache_creation_tokens: number | null
  model: string | null
  created_at: string
}

export type CreateAiMessageDto = Pick<AiMessage, "tenant_id" | "conversation_id" | "role" | "content"> &
  Partial<Pick<AiMessage,
    "knowledge_ids" | "links" | "redacted_count" | "input_tokens" | "output_tokens" |
    "cache_read_tokens" | "cache_creation_tokens" | "model"
  >>

export type AiHistoryMessage = Pick<AiMessage, "role" | "content">

export type UserRoleContext = {
  roleName: string | null
  levels: Record<ResourceKey, PermissionLevel>
}

export type StaffMatch = { id: string; display_name: string; position: string | null }

export type KnowledgeQuestionCount = { knowledge_id: string; count: number }

export type AiUsage = {
  input_tokens: number
  output_tokens: number
  cache_read_tokens: number
  cache_creation_tokens: number
}
