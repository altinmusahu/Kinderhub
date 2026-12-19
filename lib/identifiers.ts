import { z } from "zod"

// Swiss AHV/AVS number (AHV-13): 756.XXXX.XXXX.XX. Matched after removing dots, spaces and
// dashes, so "7561234567897", "756.1234.5678.97" and "756 1234 5678 97" are all caught.
// Pure — imported by server code and client components.

const AHV_DIGITS = /^756\d{10}$/

export function normalizeAhv(value: string): string {
  return value.replace(/[.\s-]/g, "")
}

export function isAhvNumber(value: string | null | undefined): boolean {
  if (!value) return false
  return AHV_DIGITS.test(normalizeAhv(value.trim()))
}

/**
 * "756.1234.5678.97" → "756.••••.••••.97". Anything that isn't an AHV number is masked except
 * its last 2 characters, so an unmasked value never reaches someone without payroll access.
 */
export function maskAhv(value: string | null | undefined): string | null {
  if (!value) return value ?? null
  const trimmed = value.trim()
  if (isAhvNumber(trimmed)) {
    const digits = normalizeAhv(trimmed)
    return `756.••••.••••.${digits.slice(-2)}`
  }
  if (trimmed.length <= 2) return "••"
  return `${"•".repeat(Math.min(trimmed.length - 2, 10))}${trimmed.slice(-2)}`
}

/** True when the value is a masked placeholder echoed back by a form, not a real number. */
export function isMaskedValue(value: string | null | undefined): boolean {
  return !!value && value.includes("•")
}

export const AHV_HELPER_TEXT = "Do not enter AHV/AVS numbers."

// "External reference" on children and parents (stored in the personal_number column):
// optional free text, max 50 chars, never an AHV number (nFADP: no AHV numbers for children
// or parents). Empty strings become null.
const externalReferenceText = z
  .string()
  .trim()
  .max(50, "External reference must be 50 characters or fewer")
  .refine((v) => !isAhvNumber(v), { message: "AHV/AVS numbers can't be stored for children or parents" })

export const externalReferenceSchema = externalReferenceText
  .nullable()
  .optional()
  .transform((v) => (v ? v : null))

/** For partial updates: absent stays undefined (leave unchanged); "" or null clears it. */
export const externalReferenceUpdateSchema = externalReferenceText
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : v ? v : null))
