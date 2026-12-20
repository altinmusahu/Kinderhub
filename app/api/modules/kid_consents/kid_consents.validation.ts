import { z } from "zod"
import { PURPOSE_KEYS, LANGUAGES } from "@/lib/consent"
import { tokenFormatSchema } from "../parent_action_tokens/parent_action_tokens.validation"

export const purposeKeySchema = z.enum(PURPOSE_KEYS)
export const languageSchema = z.enum(Object.keys(LANGUAGES) as [keyof typeof LANGUAGES, ...(keyof typeof LANGUAGES)[]])
const wording = z.string().trim().min(1).max(1500).refine(s => !/756(?:[.\s-]*\d){10}/.test(s), "Do not enter AHV/AVS numbers.")
export const purposeSchema = z.object({
  key: purposeKeySchema,
  version: z.number().int().positive(),
  text: z.object({ en: wording, de: wording, fr: wording, it: wording, al: wording }).strict(),
}).strict()

export const catalogSchema = z.array(purposeSchema).refine(rows => {
  const versions = new Map<string, number>()
  for (const { key, version } of rows) {
    if (version !== (versions.get(key) ?? 0) + 1) return false
    versions.set(key, version)
  }
  return versions.size === PURPOSE_KEYS.length
}, "Invalid purpose history")

export const decisionsSchema = z.array(z.object({
  purpose_key: purposeKeySchema,
  purpose_version: z.number().int().positive(),
  status: z.enum(["granted", "denied", "withdrawn"]),
}).strict()).min(1, "Select at least one decision").max(PURPOSE_KEYS.length)
  .refine(rows => new Set(rows.map(d => d.purpose_key)).size === rows.length, "Duplicate purpose")

export const staffConsentSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("link"), parent_id: z.string().uuid() }).strict(),
  z.object({
    action: z.literal("paper"), parent_id: z.string().uuid(), language: languageSchema,
    decisions: decisionsSchema, document_id: z.string().uuid().nullable(),
  }).strict(),
])
export const linkSubmissionSchema = z.object({
  token: tokenFormatSchema, decisions: decisionsSchema, language: languageSchema,
}).strict()
