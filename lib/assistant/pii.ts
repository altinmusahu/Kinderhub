// Simple, conservative masking of emails and phone numbers before user text leaves our servers.
// Not a full PII scrubber: it catches the obvious cases so staff don't paste contact details
// into the model by accident.

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g

// A run of digits with optional leading + and common separators. Filtered below so that
// dates (10.12.2026, 2026-12-10) and short numbers (ages, counts) are left alone.
const PHONE_CANDIDATE_RE = /(?<![\w@])\+?\d[\d\s().\/-]{5,}\d(?!\w)/g
const DATE_LIKE_RE = /^\d{1,4}[./-]\d{1,2}[./-]\d{1,4}$/

export const EMAIL_MASK = "[email]"
export const PHONE_MASK = "[phone]"

export function maskPii(text: string): { text: string; redactions: number } {
  let redactions = 0

  let out = text.replace(EMAIL_RE, () => {
    redactions++
    return EMAIL_MASK
  })

  out = out.replace(PHONE_CANDIDATE_RE, (match) => {
    const trimmed = match.trim()
    const digits = trimmed.replace(/\D/g, "")
    if (digits.length < 8 || digits.length > 15) return match
    if (DATE_LIKE_RE.test(trimmed)) return match
    redactions++
    return PHONE_MASK
  })

  return { text: out, redactions }
}
