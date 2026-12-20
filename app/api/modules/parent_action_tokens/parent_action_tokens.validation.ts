import { z } from "zod"

export const PARENT_ACTION_PURPOSES = ["contract_sign", "incident_ack", "consent"] as const
export type ParentActionPurpose = typeof PARENT_ACTION_PURPOSES[number]

/** 32 random bytes, base64url without padding. Checked before any database lookup. */
export const tokenFormatSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)

export const issueParentActionTokenSchema = z.object({
  tenantId: z.string().uuid(),
  parentId: z.string().uuid(),
  purpose: z.enum(PARENT_ACTION_PURPOSES, { message: "Unknown purpose" }),
  entityType: z.string().regex(/^[a-z_]{1,40}$/),
  entityId: z.string().uuid(),
  ttlHours: z.number().int().min(1).max(24 * 30).optional(),
})

// Request details stored with a used token. Trimmed to fit, never rejected: a long user agent
// must not stop a parent from completing the action.
export const consumeContextSchema = z.object({
  ip: z.string().trim().nullish().transform((v) => (v ? v.slice(0, 64) : null)),
  userAgent: z.string().trim().nullish().transform((v) => (v ? v.slice(0, 400) : null)),
})
