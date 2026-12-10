// Central knobs for the AI assistant. Change limits/model here, nowhere else.

export const ASSISTANT_MODEL = "claude-haiku-5-5"

// Thinking is on by default on Haiku 5.5 and counts against max_tokens, so leave headroom
// above the ~1-sentence + steps answer we ask for. A truncated answer is worse than a cent.
export const ASSISTANT_MAX_TOKENS = 1500
export const ASSISTANT_EFFORT = "low" as const

// Safety cap on model↔tool round trips per user message (find_staff_member is the only one that loops).
export const ASSISTANT_MAX_TOOL_ROUNDS = 4

export const ASSISTANT_HISTORY_LIMIT = 10
export const ASSISTANT_MESSAGE_MAX_CHARS = 1000

// Monthly question cap per tenant, keyed by subscription_plans.code. null = unlimited.
// A tenant with no subscription row falls back to DEFAULT_PLAN_CODE.
export const MONTHLY_QUESTION_LIMITS: Record<string, number | null> = {
  starter: 500,
  growth: 3000,
  enterprise: null,
}
export const DEFAULT_PLAN_CODE = "starter"

// Per-user burst limit. Counted from ai_messages in the DB (not in memory) so it holds across
// Vercel serverless instances.
export const RATE_LIMIT_PER_MINUTE = 10

export function isAssistantEnabled(): boolean {
  return process.env.NEXT_PUBLIC_AI_ASSISTANT_ENABLED === "true"
}
