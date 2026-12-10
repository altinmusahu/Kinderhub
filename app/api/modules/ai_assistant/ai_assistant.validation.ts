import { z } from "zod"
import { ASSISTANT_MESSAGE_MAX_CHARS } from "@/lib/assistant/config"

export const aiMessageRoleSchema = z.enum(["user", "assistant"])
export const aiFeedbackSchema = z.enum(["up", "down"])

export const askAssistantSchema = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().min(1, "Message is required").max(ASSISTANT_MESSAGE_MAX_CHARS, `Message must be at most ${ASSISTANT_MESSAGE_MAX_CHARS} characters`),
})

export const feedbackSchema = z.object({
  feedback: aiFeedbackSchema,
  comment: z.string().trim().max(1000).optional(),
})

export type AskAssistantInput = z.infer<typeof askAssistantSchema>
export type FeedbackInput = z.infer<typeof feedbackSchema>
