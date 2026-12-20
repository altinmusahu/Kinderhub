// Accounting export: a double-entry journal as CSV (semicolon-separated, UTF-8 with BOM, so Excel
// in Switzerland opens it directly; amounts as plain decimals with a dot).

import { minorToDecimalString } from "./money"

export type JournalRow = {
  date: string
  document: string
  type: "invoice" | "vat" | "fee" | "void" | "payment"
  description: string
  debit_account: string
  credit_account: string
  amount_minor: number
  currency: string
  family: string
  reference: string
}

const HEADER = ["date", "document", "type", "description", "debit_account", "credit_account", "amount", "currency", "family", "reference"]

function cell(v: string): string {
  // Formula injection guard for spreadsheet apps, then CSV quoting.
  const safe = /^[=+\-@\t\r]/.test(v) && !/^-?\d/.test(v) ? `'${v}` : v
  return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function journalCsv(rows: JournalRow[]): string {
  const lines = [HEADER.join(";")]
  for (const r of rows) {
    lines.push([r.date, r.document, r.type, r.description, r.debit_account, r.credit_account, minorToDecimalString(r.amount_minor), r.currency, r.family, r.reference].map(cell).join(";"))
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`
}
