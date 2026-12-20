import { z } from "zod"
import {
  CONCERN_CATEGORIES, CONCERN_STATUSES, DECISIONS, MANUAL_ENTRY_TYPES, MANUAL_STATUSES,
  kesbContactsSettingSchema, leadsSettingSchema,
} from "@/lib/child-protection"
import { AHV_IN_TEXT } from "@/lib/staff-compliance"

// D7: free text never carries an AHV/AVS number.
const text = (max: number, message = "Required") =>
  z.string().trim().min(1, message).max(max, `At most ${max} characters`)
    .refine((v) => !AHV_IN_TEXT.test(v), "Don't enter AHV/AVS numbers")
const optionalText = (max: number) =>
  z.string().trim().max(max, `At most ${max} characters`)
    .refine((v) => !AHV_IN_TEXT.test(v), "Don't enter AHV/AVS numbers")
    .nullish().transform((v) => v || null)

/** ISO date-time with offset (the browser sends toISOString()); not more than an hour ahead. */
const pastDateTime = z.iso.datetime({ offset: true, message: "Use a valid date and time" })
  .refine((v) => Date.parse(v) <= Date.now() + 60 * 60 * 1000, "That is in the future")

/** Step 1 — the facts, as any staff member submits them. */
export const submitConcernSchema = z.object({
  kid_id: z.string().uuid("Choose the child"),
  observed_at: pastDateTime,
  category: z.enum(CONCERN_CATEGORIES, { message: "Choose a category" }),
  description: text(10000, "Describe what you saw or heard"),
  child_statements: optionalText(5000),
  actions_taken: optionalText(5000),
}).strict()
export type SubmitConcernInput = z.infer<typeof submitConcernSchema>

/** A note, a consultation (step 2) or a meeting with the parents. Files come as multipart. */
export const entrySchema = z.object({
  entry_type: z.enum(MANUAL_ENTRY_TYPES, { message: "Unknown entry type" }),
  occurred_at: pastDateTime,
  body: text(10000, "Write what was said or decided"),
  participants: optionalText(500),
}).strict()
export type EntryInput = z.infer<typeof entrySchema>

/** Step 3 — the decision with its reasoning. Reporting to the KESB needs the date of the report. */
export const decisionSchema = z.object({
  decision: z.enum(DECISIONS, { message: "Choose a decision" }),
  reasoning: text(10000, "Give the reasoning for the decision"),
  kesb_reported_at: z.iso.date({ message: "Use a valid date" }).nullish().transform((v) => v ?? null),
  kesb_reference: optionalText(100),
}).strict().superRefine((v, ctx) => {
  if (v.decision === "report_to_kesb" && !v.kesb_reported_at) {
    ctx.addIssue({ code: "custom", path: ["kesb_reported_at"], message: "Enter the date of the report to the KESB" })
  }
  if (v.decision !== "report_to_kesb" && (v.kesb_reported_at || v.kesb_reference)) {
    ctx.addIssue({ code: "custom", path: ["kesb_reported_at"], message: "KESB details belong to a KESB report only" })
  }
  // One day of slack: the browser's local "today" can be a day ahead of UTC (Swiss evenings).
  if (v.kesb_reported_at && v.kesb_reported_at > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) {
    ctx.addIssue({ code: "custom", path: ["kesb_reported_at"], message: "The report date can't be in the future" })
  }
})
export type DecisionInput = z.infer<typeof decisionSchema>

/** Closing (with the reason) or reopening. Every other status follows the flow. */
export const statusSchema = z.object({
  status: z.enum(MANUAL_STATUSES, { message: "Unknown status" }),
  reason: text(2000, "Give the reason"),
}).strict()
export type StatusInput = z.infer<typeof statusSchema>

export const concernStatusFilterSchema = z.enum(CONCERN_STATUSES).optional()

export const leadsInputSchema = leadsSettingSchema
export const kesbContactsInputSchema = kesbContactsSettingSchema
