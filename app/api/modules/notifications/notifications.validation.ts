import { z } from "zod"

/** notifications.type. Feature tasks add their own types here. */
export const NOTIFICATION_TYPES = [
  "general", "incident_review", "incident_acknowledged", "contract_signed",
  // Daily staff-compliance job: one staff member's own check, and the managers' digest.
  "compliance_due", "compliance_digest",
  // Daily billing job: reminders sent today (counts only).
  "billing_reminders",
  // Child protection: a concern was submitted. Fixed text, never the child or the category.
  "child_protection",
] as const
export type NotificationType = typeof NOTIFICATION_TYPES[number]

const uuid = z.string().uuid()

export const createNotificationSchema = z.object({
  tenantId: uuid,
  recipient: z.union([z.object({ userId: uuid }).strict(), z.object({ roleId: uuid }).strict()]),
  type: z.enum(NOTIFICATION_TYPES, { message: "Unknown notification type" }),
  // Never sensitive data (health, child protection, payroll): name the record, link to it.
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().max(1000).nullish().transform((v) => v || null),
  entityType: z.string().trim().regex(/^[a-z_]{1,40}$/).nullish().transform((v) => v ?? null),
  entityId: uuid.nullish().transform((v) => v ?? null),
  email: z.boolean().optional().default(false),
}).refine((v) => (v.entityType === null) === (v.entityId === null), {
  message: "entityType and entityId go together", path: ["entityId"],
})

export const listNotificationsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const notificationIdSchema = uuid
