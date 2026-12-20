// Types and defaults of the three billing settings (tenant_settings keys billing, billing.rules,
// billing.dunning). Schemas: app/api/modules/billing/billing.settings.ts.

import type { NumberingRule } from "./numbering"

export const INVOICE_LANGUAGES = ["de", "fr", "it", "en"] as const
export type InvoiceLanguage = typeof INVOICE_LANGUAGES[number]

export type CreditorAddress = { name: string; street: string; building_number: string | null; postal_code: string; city: string; country: string }

export type BillingSettings = {
  /** null = taken from Settings → Legal & registration (tenant_legal_info). */
  creditor: CreditorAddress | null
  /** Normal IBAN (SCOR references) and/or QR-IBAN (QRR references; preferred when set). */
  iban: string | null
  qr_iban: string | null
  numbering: NumberingRule
  payment_terms_days: number
  /** Childcare is usually VAT-exempt in Switzerland (Art. 21 MWSTG): off by default. */
  vat: { enabled: boolean; rate_percent: number; number: string | null }
  language: InvoiceLanguage
  /** null = the tenant's CHF row in currency. */
  currency_id: string | null
  /** Accounting CSV (Swiss SME chart of accounts by default). */
  accounting: { receivables_account: string; revenue_account: string; bank_account: string; vat_account: string; fees_account: string }
}

export const DEFAULT_BILLING_SETTINGS: BillingSettings = {
  creditor: null,
  iban: null,
  qr_iban: null,
  numbering: { format: "{YYYY}-{SEQ:5}", reset: "yearly" },
  payment_terms_days: 30,
  vat: { enabled: false, rate_percent: 8.1, number: null },
  language: "de",
  currency_id: null,
  accounting: { receivables_account: "1100", revenue_account: "3400", bank_account: "1020", vat_account: "2200", fees_account: "3800" },
}

export type BillingRules = {
  /** Second child of a family (by tuition, highest first) and every further child. */
  sibling_discount: { enabled: boolean; second_child_percent: number; third_plus_percent: number }
  /**
   * Credit for long absences of the PREVIOUS month (invoices are for the month ahead): booked days
   * absent in a row of at least min_consecutive_days, credited at credit_percent of the day value.
   */
  absence: { enabled: boolean; min_consecutive_days: number; credit_percent: number }
  /** Meal charged per booked day of these kinds; 0 = no meal line. */
  meals: { price_per_day_minor: number; on: ("full" | "half_am" | "half_pm")[] }
}

export const DEFAULT_BILLING_RULES: BillingRules = {
  sibling_discount: { enabled: false, second_child_percent: 10, third_plus_percent: 20 },
  absence: { enabled: false, min_consecutive_days: 10, credit_percent: 50 },
  meals: { price_per_day_minor: 0, on: ["full", "half_am"] },
}

export type DunningLevel = { days_after_due: number; fee_minor: number; subject: string; body: string }
export type DunningSettings = { enabled: boolean; levels: [DunningLevel, DunningLevel, DunningLevel] }

/** Placeholders: {{family}}, {{invoice_number}}, {{open_amount}}, {{due_date}}, {{fee}}, {{iban}}, {{reference}}, {{creditor}}. */
export const DEFAULT_DUNNING: DunningSettings = {
  enabled: false,
  levels: [
    {
      days_after_due: 10, fee_minor: 0,
      subject: "Payment reminder: invoice {{invoice_number}}",
      body: "Dear {{family}},\n\nWe have not yet received payment for invoice {{invoice_number}} (due {{due_date}}). The open amount is {{open_amount}}.\n\nPlease transfer it to {{iban}} with the reference {{reference}}. If you have already paid, please ignore this message.\n\nKind regards,\n{{creditor}}",
    },
    {
      days_after_due: 30, fee_minor: 2000,
      subject: "Second reminder: invoice {{invoice_number}}",
      body: "Dear {{family}},\n\nInvoice {{invoice_number}} (due {{due_date}}) is still open. We have added a reminder fee of {{fee}}; the open amount is now {{open_amount}}.\n\nPlease transfer it within 10 days to {{iban}} with the reference {{reference}}.\n\nKind regards,\n{{creditor}}",
    },
    {
      days_after_due: 50, fee_minor: 3000,
      subject: "Final reminder: invoice {{invoice_number}}",
      body: "Dear {{family}},\n\nDespite two reminders, invoice {{invoice_number}} (due {{due_date}}) is still open. We have added a fee of {{fee}}; the open amount is now {{open_amount}}.\n\nWithout payment within 10 days we will have to take further steps. Please contact us if you need a payment plan.\n\n{{iban}} · reference {{reference}}\n\n{{creditor}}",
    },
  ],
}

/** {{name}} → value; unknown placeholders stay as written. */
export function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (all, key: string) => (key in values ? values[key] : all))
}
