// Invoice status after payments / on a date. draft and void are set explicitly, never derived.

export const INVOICE_STATUSES = ["draft", "issued", "partially_paid", "paid", "overdue", "void"] as const
export type InvoiceStatus = typeof INVOICE_STATUSES[number]
export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Draft", issued: "Issued", partially_paid: "Partially paid", paid: "Paid", overdue: "Overdue", void: "Void",
}

/** Open amount (never negative: an overpayment is a credit on the family balance). */
export function openMinor(inv: { total_minor: number; paid_minor: number }): number {
  return Math.max(0, inv.total_minor - inv.paid_minor)
}

export function derivedStatus(
  inv: { status: InvoiceStatus; total_minor: number; paid_minor: number; due_date: string | null },
  today: string,
): InvoiceStatus {
  if (inv.status === "draft" || inv.status === "void") return inv.status
  if (inv.paid_minor >= inv.total_minor) return "paid"
  if (inv.due_date && inv.due_date < today) return "overdue"
  return inv.paid_minor > 0 ? "partially_paid" : "issued"
}
