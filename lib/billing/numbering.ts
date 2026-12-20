// Invoice number format, e.g. "{YYYY}-{SEQ:5}" → "2027-00042". Tokens: {YYYY}, {YY}, {SEQ} or
// {SEQ:n} (zero-padded to n). The sequence restarts every year ("yearly", the format must then
// contain the year) or never ("never"). The number itself is assigned by the database function
// issue_invoice(); this file only splits the format into prefix / padding / suffix for it.

export type NumberingRule = { format: string; reset: "yearly" | "never" }

const SEQ_TOKEN = /\{SEQ(?::(\d{1,2}))?\}/g

export function validateNumbering(rule: NumberingRule): string | null {
  const seqs = rule.format.match(SEQ_TOKEN) ?? []
  if (seqs.length !== 1) return "The format needs exactly one {SEQ} or {SEQ:n}"
  const rest = rule.format.replace(SEQ_TOKEN, "").replace(/\{YYYY\}|\{YY\}/g, "")
  if (/[{}]/.test(rest)) return "Unknown token: use {YYYY}, {YY} and {SEQ:n}"
  if (!/^[A-Za-z0-9\-_/.]*$/.test(rest)) return "Use letters, digits and - _ / . around the tokens"
  if (rule.reset === "yearly" && !/\{YYYY\}|\{YY\}/.test(rule.format)) return "A yearly sequence needs {YYYY} or {YY} in the format"
  if (rule.format.length > 40) return "The format is too long"
  return null
}

/** prefix / pad / suffix for a year, and the sequence scope ("2027" or "all"). */
export function numberingParts(rule: NumberingRule, year: number): { scope: string; prefix: string; suffix: string; pad: number } {
  const err = validateNumbering(rule)
  if (err) throw new Error(err)
  const withYear = rule.format.replace(/\{YYYY\}/g, String(year)).replace(/\{YY\}/g, String(year).slice(-2))
  const m = /\{SEQ(?::(\d{1,2}))?\}/.exec(withYear)!
  return {
    scope: rule.reset === "yearly" ? String(year) : "all",
    prefix: withYear.slice(0, m.index),
    suffix: withYear.slice(m.index + m[0].length),
    pad: m[1] ? Number(m[1]) : 1,
  }
}

/** What issue_invoice() produces (for previews and tests). */
export function formatInvoiceNumber(rule: NumberingRule, year: number, seq: number): string {
  const p = numberingParts(rule, year)
  return `${p.prefix}${String(seq).padStart(p.pad, "0")}${p.suffix}`
}
