import { z } from "zod"
import { SENSITIVE_ACTIONS, SENSITIVE_CONTEXTS, SENSITIVE_RESOURCES, SENSITIVE_SUBJECT_TYPES } from "./sensitive_access.types"

export const sensitiveAccessInputSchema = z.object({
  tenantId: z.string().uuid(),
  userId: z.string().uuid(),
  resource: z.enum(SENSITIVE_RESOURCES),
  action: z.enum(SENSITIVE_ACTIONS),
  context: z.enum(SENSITIVE_CONTEXTS),
  subjectType: z.enum(SENSITIVE_SUBJECT_TYPES),
  subjectId: z.string().uuid(),
  kidIds: z.array(z.string().uuid()).transform((ids) => [...new Set(ids)]),
  userIds: z.array(z.string().uuid()).optional().default([]).transform((ids) => [...new Set(ids)]),
})
