import { z } from "zod"
import { INCIDENT_SEVERITIES, INCIDENT_TYPES, NOTIFIED_METHODS, type IncidentSeverity, type IncidentType } from "./incidents.types"

const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null)

/**
 * Legacy values (before 20261220120100) → the normalised vocabulary. The migration applies the
 * same mapping; reading through it also covers rows written by old code between the migration
 * and the deploy. Unknown types become "other".
 */
export function normaliseIncidentType(raw: string | null | undefined): IncidentType {
  const v = (raw ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_")
  if ((INCIDENT_TYPES as readonly string[]).includes(v)) return v as IncidentType
  if (v === "behavior") return "behaviour"
  if (v === "allergic_reaction" || v === "allergy") return "allergy_reaction"
  if (v === "medication") return "medication_error"
  if (v === "nearmiss") return "near_miss"
  return "other"
}

export function normaliseSeverity(raw: string | null | undefined): IncidentSeverity {
  const v = (raw ?? "").trim().toLowerCase()
  if ((INCIDENT_SEVERITIES as readonly string[]).includes(v)) return v as IncidentSeverity
  if (v === "low") return "minor"
  if (v === "medium") return "moderate"
  if (v === "high" || v === "critical" || v === "severe") return "serious"
  return "moderate"
}

const detailFields = {
  incident_type: z.enum(INCIDENT_TYPES, { message: "Pick an incident type" }),
  severity: z.enum(INCIDENT_SEVERITIES, { message: "Pick a severity" }),
  occurred_at: z.string().datetime({ offset: true, message: "When did it happen?" })
    .refine((v) => new Date(v).getTime() <= Date.now() + 5 * 60_000, "The time can't be in the future"),
  location_text: text(200),
  description: z.string().trim().min(1, "Describe what happened").max(4000),
  action_taken: text(2000),
  first_aid_given: text(2000),
  witnesses_text: text(500),
  follow_up_needed: z.boolean().optional().default(false),
  follow_up_notes: text(2000),
}

/** Report an incident. submit=false saves a draft. */
export const createIncidentSchema = z.object({
  kid_id: z.string().uuid("Select a child"),
  ...detailFields,
  submit: z.boolean().optional().default(true),
}).strict()

/** Edit while draft/submitted; follow-up fields until closed. */
export const updateIncidentSchema = z.object(detailFields).partial().strict()
export const FOLLOW_UP_FIELDS = ["follow_up_needed", "follow_up_notes"] as const

export const transitionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("submit") }).strict(),
  z.object({ action: z.literal("review") }).strict(),
  z.object({
    action: z.literal("notify"),
    method: z.enum(NOTIFIED_METHODS, { message: "How was the parent told?" }),
    parent_id: z.string().uuid("Pick the parent who should acknowledge"),
  }).strict(),
  z.object({ action: z.literal("close") }).strict(),
])
export type TransitionInput = z.infer<typeof transitionSchema>

/** Parent's acknowledgement on /p/<token>. */
export const acknowledgeSchema = z.object({
  token: z.string().min(1),
  read: z.literal(true, { message: "Please confirm you have read the report" }),
  comment: text(1000),
}).strict()

export type CreateIncidentInput = z.input<typeof createIncidentSchema>
export type UpdateIncidentInput = z.input<typeof updateIncidentSchema>
