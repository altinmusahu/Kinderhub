// Server-side CSV. Cells starting with = + - @ (or tab/CR) are prefixed with ' so spreadsheet
// apps don't run them as formulas (CSV injection).
export function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv<T>(rows: T[], columns: [header: string, value: (row: T) => unknown][]): string {
  const lines = [columns.map(([h]) => csvCell(h)).join(",")]
  for (const r of rows) lines.push(columns.map(([, f]) => csvCell(f(r))).join(","))
  return "\uFEFF" + lines.join("\r\n") + "\r\n"
}
