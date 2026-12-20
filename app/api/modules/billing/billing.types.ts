import type { InvoiceStatus } from "@/lib/billing/status"
import type { AgeBand, FamilyDraft, IncomeBand, LineType, TariffUnit } from "@/lib/billing/run"

export const PAYER_TYPES = ["family", "subsidy_program"] as const
export type PayerType = typeof PAYER_TYPES[number]

export const PAYMENT_METHODS = ["qr_bill", "bank_transfer", "cash", "card", "other"] as const
export type PaymentMethod = typeof PAYMENT_METHODS[number]
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  qr_bill: "QR-bill", bank_transfer: "Bank transfer", cash: "Cash", card: "Card", other: "Other",
}
export const PAYMENT_SOURCES = ["manual", "camt054", "camt053"] as const
export type PaymentSource = typeof PAYMENT_SOURCES[number]

/** billing row (the invoice header). `amount` is the legacy major-unit column (still written). */
export type Invoice = {
  id: string
  tenant_id: string
  invoice_number: string | null
  family_id: string | null
  amount: number | null
  due_date: string | null
  status: InvoiceStatus
  currency_id: string | null
  period_start: string | null
  period_end: string | null
  issued_at: string | null
  subtotal_minor: number
  total_minor: number
  paid_minor: number
  qr_reference: string | null
  pdf_document_id: string | null
  reminder_level: number
  last_reminder_at: string | null
  payer_type: PayerType
  payer_id: string | null
  updated_at: string
  invoice_seq: number | null
  invoice_seq_scope: string | null
}

export type InvoiceLine = {
  id: string
  tenant_id: string
  billing_id: string
  kid_id: string | null
  booking_id: string | null
  description: string
  quantity: number
  unit_price_minor: number
  amount_minor: number
  line_type: LineType
  position: number
  kid_subsidy_id: string | null
  source_billing_id: string | null
  created_at: string
}

export type Payment = {
  id: string
  tenant_id: string
  billing_id: string | null
  family_id: string | null
  amount_minor: number
  currency_id: string
  paid_at: string
  method: PaymentMethod
  bank_reference: string | null
  source: PaymentSource
  import_key: string | null
  payer_name: string | null
  created_by: string | null
  created_at: string
}

export type InvoiceListItem = Invoice & {
  family_name: string | null
  currency: string
  open_minor: number
  /** Status as of today (an issued invoice past its due date shows as overdue). */
  display_status: InvoiceStatus
}

export type PaymentView = Payment & { currency: string; invoice_number: string | null; family_name: string | null }

export type InvoiceDetail = InvoiceListItem & {
  lines: InvoiceLine[]
  payments: PaymentView[]
  vat_minor: number
}

export type Tariff = {
  id: string
  tenant_id: string
  name: string
  unit: TariffUnit
  price_minor: number
  currency_id: string
  valid_from: string
  valid_until: string | null
  location_id: string | null
  age_band: AgeBand | null
  income_bands: IncomeBand[] | null
  created_at: string
  updated_at: string
}

export type RunPreview = {
  month: string
  label: string
  currency: string
  families: (FamilyDraft & { already_invoiced: string | null })[]
  /** What each subsidy programme will be invoiced for the families ready to bill. */
  programs: { program_id: string; program_name: string; children: number; total_minor: number }[]
  totals: { families: number; billable: number; total_minor: number; warnings: number }
}

export type BankImportResult = {
  kind: "camt.053" | "camt.054"
  credits: number
  imported: number
  matched: number
  unmatched: number
  duplicates: number
  unknown_currency: number
  skipped: { debits: number; reversals: number; not_booked: number }
}

export type FamilyBilling = {
  family_id: string
  balance_minor: number
  currency: string
  invoices: InvoiceListItem[]
  payments: PaymentView[]
}
