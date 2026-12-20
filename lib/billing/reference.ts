// Payment references for the QR-bill (SIX IG QR-bill v2.3):
//   QRR  — 27 digits, last one a modulo-10 recursive check digit; required with a QR-IBAN.
//   SCOR — ISO 11649 creditor reference "RF" + 2 check digits + up to 21 characters; with a normal IBAN.
// Both encode the invoice's numbering scope and sequence number, so a payment can be matched to
// exactly one invoice of the tenant.

const MOD10_TABLE = [0, 9, 4, 6, 8, 2, 7, 1, 3, 5]

/** Modulo 10 recursive check digit (Swiss payment slips). */
export function mod10Recursive(digits: string): number {
  let carry = 0
  for (const ch of digits) carry = MOD10_TABLE[(carry + Number(ch)) % 10]
  return (10 - carry) % 10
}

/** Digits identifying an invoice: scope (year, or 0000 when numbering never resets) + 10-digit seq. */
export function referenceDigits(scope: string, seq: number): string {
  const year = /^\d{4}$/.test(scope) ? scope : "0000"
  if (!Number.isInteger(seq) || seq < 1 || seq > 9_999_999_999) throw new Error("Invalid invoice sequence")
  return `${year}${String(seq).padStart(10, "0")}`
}

export function qrReference(scope: string, seq: number): string {
  const body = referenceDigits(scope, seq).padStart(26, "0")
  return `${body}${mod10Recursive(body)}`
}

/** ISO 7064 mod 97-10 over the alphanumeric body + "RF00". */
function mod97(s: string): number {
  let rem = 0
  for (const ch of s) {
    const code = /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch
    for (const d of code) rem = (rem * 10 + Number(d)) % 97
  }
  return rem
}

export function scorReference(scope: string, seq: number): string {
  const body = referenceDigits(scope, seq)
  const check = 98 - mod97(`${body}RF00`)
  return `RF${String(check).padStart(2, "0")}${body}`
}

/** Spaces removed, upper case: how references are stored and compared. */
export function normaliseReference(ref: string | null | undefined): string | null {
  if (!ref) return null
  const r = ref.replace(/\s+/g, "").toUpperCase()
  return r || null
}

export function isValidQrReference(ref: string): boolean {
  return /^\d{27}$/.test(ref) && mod10Recursive(ref.slice(0, 26)) === Number(ref[26])
}

export function isValidScorReference(ref: string): boolean {
  if (!/^RF\d{2}[A-Z0-9]{1,21}$/.test(ref)) return false
  return mod97(`${ref.slice(4)}${ref.slice(0, 4)}`) === 1
}

/** A QR-IBAN has an institution id (IID, positions 5–9) of 30000–31999. */
export function isQrIban(iban: string): boolean {
  const s = iban.replace(/\s+/g, "").toUpperCase()
  if (!/^(CH|LI)\d{19}$/.test(s)) return false
  const iid = Number(s.slice(4, 9))
  return iid >= 30000 && iid <= 31999
}

export function isValidIban(iban: string): boolean {
  const s = iban.replace(/\s+/g, "").toUpperCase()
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false
  return mod97(`${s.slice(4)}${s.slice(0, 4)}`) === 1
}
