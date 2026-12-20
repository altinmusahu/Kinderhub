import { z } from "zod"
import { isAhvNumber } from "@/lib/identifiers"
import { AHV_IN_TEXT } from "@/lib/staff-compliance"
import { CANTONS, SUBSIDY_AMOUNT_TYPES, SUBSIDY_STATUSES } from "@/lib/billing/subsidy"


const uuid = z.string().uuid()
const date = z.string().date("Use a valid date")
const optText = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null)
const noAhv = (max: number) => optText(max).refine((v) => !v || !AHV_IN_TEXT.test(v), { message: "Don't enter AHV/AVS numbers" })

export const programSchema = z.object({
  name: z.string().trim().min(1, "Name the programme").max(120),
  municipality: optText(120),
  canton: z.enum(CANTONS, { message: "Unknown canton" }).nullish().transform((v) => v ?? null),
  payer_name: optText(70),
  payer_address: optText(200),
  notes: noAhv(2000),
}).strict()
export type ProgramInput = z.infer<typeof programSchema>

export const kidSubsidySchema = z.object({
  program_id: uuid,
  booking_id: uuid.nullish().transform((v) => v ?? null),
  valid_from: date,
  valid_until: date.nullish().transform((v) => v ?? null),
  amount_type: z.enum(SUBSIDY_AMOUNT_TYPES, { message: "Unknown amount type" }),
  amount_minor: z.number().int().min(0).max(10_000_000).nullish().transform((v) => v ?? null),
  percent: z.number().min(0).max(100)
    .refine((p) => Math.abs(p * 1000 - Math.round(p * 1000)) < 1e-6, "At most 3 decimals")
    .nullish().transform((v) => v ?? null),
  reference_number: z.string().trim().max(60).nullish().transform((v) => v || null)
    .refine((v) => !v || (!isAhvNumber(v) && !AHV_IN_TEXT.test(v)), { message: "AHV/AVS numbers can't be stored for children or parents" }),
  confirmed_care_percentage: z.number().min(0).max(100)
    .refine((p) => Math.abs(p * 10 - Math.round(p * 10)) < 1e-6, "At most 1 decimal")
    .nullish().transform((v) => v ?? null),
  status: z.enum(SUBSIDY_STATUSES).default("pending"),
}).strict()
  .refine((s) => !s.valid_until || s.valid_until >= s.valid_from, { message: "Valid until is before valid from", path: ["valid_until"] })
  .refine((s) => s.amount_type === "percentage" ? s.percent !== null : s.amount_minor !== null,
    { message: "Enter the amount", path: ["amount_minor"] })
export type KidSubsidyInput = z.infer<typeof kidSubsidySchema>
