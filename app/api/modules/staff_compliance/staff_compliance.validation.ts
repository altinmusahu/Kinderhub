import { z } from "zod"
import {
  AHV_IN_TEXT, CRIMINAL_RECORD_RESULTS, STAFF_CHECK_TYPES, isCriminalRecordType, type ComplianceRules,
} from "@/lib/staff-compliance"

const date = z.string().date("Use a valid date")
const noAhv = (v: string | null | undefined) => !v || !AHV_IN_TEXT.test(v)
const AHV_MESSAGE = "Don't enter AHV/AVS numbers"
const checkType = z.enum(STAFF_CHECK_TYPES, { message: "Unknown check type" })

const typeList = z.array(checkType).max(STAFF_CHECK_TYPES.length).transform((t) => [...new Set(t)])

export const complianceRulesSchema = z.object({
  required_for_all: typeList,
  required_by_role: z.array(z.object({ role_id: z.string().uuid(), types: typeList }).strict()).max(50)
    .refine((r) => new Set(r.map((x) => x.role_id)).size === r.length, "One entry per role"),
  renewal_months: z.object(
    Object.fromEntries(STAFF_CHECK_TYPES.map((t) => [t, z.number().int().min(1).max(240).nullable()])) as Record<(typeof STAFF_CHECK_TYPES)[number], z.ZodNullable<z.ZodNumber>>,
  ).strict(),
  expiring_within_days: z.number().int().min(7).max(365),
  new_hire_days: z.number().int().min(7).max(730),
}).strict() satisfies z.ZodType<ComplianceRules>

const fields = {
  title: z.string().trim().max(120).nullish().transform((v) => v || null).refine(noAhv, AHV_MESSAGE),
  issued_on: date,
  expires_on: date.nullish().transform((v) => v ?? null),
  /** true = "I have checked the original" (sets verified_by / verified_at to the current user / now). */
  verified: z.boolean().optional(),
  result: z.enum(CRIMINAL_RECORD_RESULTS, { message: "Unknown result" }).nullish().transform((v) => v ?? null),
  notes: z.string().trim().max(1000).nullish().transform((v) => v || null).refine(noAhv, AHV_MESSAGE),
}

type ItemShape = { type: string; issued_on?: string; expires_on?: string | null; result?: string | null; notes?: string | null; verified?: boolean }

/** Rules that depend on the type; used on create and on the merged row of an update. */
export function checkItemRules(v: ItemShape, ctx: z.RefinementCtx) {
  if (v.issued_on && v.expires_on && v.expires_on < v.issued_on) {
    ctx.addIssue({ code: "custom", path: ["expires_on"], message: "The expiry date is before the issue date" })
  }
  if (isCriminalRecordType(v.type)) {
    if (v.notes) ctx.addIssue({ code: "custom", path: ["notes"], message: "No notes on criminal-record checks: record only the result" })
    if (!v.result) ctx.addIssue({ code: "custom", path: ["result"], message: "Record the result of the extract" })
    if (v.verified === false) ctx.addIssue({ code: "custom", path: ["verified"], message: "A criminal-record check is recorded by the person who checked the extract" })
  } else if (v.result) {
    ctx.addIssue({ code: "custom", path: ["result"], message: "A result is only recorded for criminal-record extracts" })
  }
}

export const createItemSchema = z.object({ type: checkType, ...fields }).strict().superRefine(checkItemRules)
export type CreateItemInput = z.infer<typeof createItemSchema>

/** The type can't change (create a new item instead). */
export const updateItemSchema = z.object(fields).partial().strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update")
export type UpdateItemInput = z.infer<typeof updateItemSchema>

export const newHireQuerySchema = z.object({
  days: z.coerce.number().int().min(7).max(730).optional(),
  format: z.enum(["json", "xlsx"]).default("json"),
})
