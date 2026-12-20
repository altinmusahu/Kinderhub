// Invoice PDF (A4) with the Swiss QR-bill payment part (swissqrbill, SIX IG QR-bill v2.3:
// structured "S" addresses only). Server-only (pdfkit). Text uses the built-in Helvetica
// (WinAnsi), so amounts use an ASCII minus.

import PDFDocument from "pdfkit"
import { SwissQRBill } from "swissqrbill/pdf"
import type { Data as QRData } from "swissqrbill/types"
import { minorToDecimalString } from "./money"
import type { CreditorAddress, InvoiceLanguage } from "./settings"
import type { StructuredAddress } from "./address"

export type PdfLine = { description: string; quantity: number; unit_price_minor: number; amount_minor: number }

export type InvoicePdfInput = {
  language: InvoiceLanguage
  currency: string
  creditor: CreditorAddress
  /** The account matching the reference: QR-IBAN for QRR, IBAN for SCOR. */
  account: string
  reference: string
  debtor: StructuredAddress | null
  /** Shown above the address window when the debtor address can't be structured. */
  debtor_name: string
  invoice_number: string
  issued_on: string
  due_date: string | null
  period: { start: string; end: string } | null
  lines: PdfLine[]
  subtotal_minor: number
  vat: { rate_percent: number; amount_minor: number; number: string | null } | null
  total_minor: number
  /** Reminders: the open amount (incl. fees) is what the QR part asks for. */
  reminder: { level: number; paid_minor: number; open_minor: number } | null
}

const L: Record<InvoiceLanguage, Record<string, string>> = {
  de: { invoice: "Rechnung", reminder: "Mahnung", number: "Rechnungsnummer", date: "Datum", period: "Zeitraum", due: "Zahlbar bis", desc: "Beschreibung", qty: "Menge", unit: "Preis", amount: "Betrag", subtotal: "Zwischentotal", vat: "MWST", total: "Total", paid: "Bereits bezahlt", open: "Offener Betrag", vatno: "MWST-Nr.", nothing: "Nichts zu bezahlen: Der Betrag ist vollständig durch die Subvention gedeckt." },
  fr: { invoice: "Facture", reminder: "Rappel", number: "Numéro de facture", date: "Date", period: "Période", due: "Payable jusqu’au", desc: "Description", qty: "Quantité", unit: "Prix", amount: "Montant", subtotal: "Sous-total", vat: "TVA", total: "Total", paid: "Déjà payé", open: "Montant ouvert", vatno: "N° TVA", nothing: "Rien à payer : le montant est entièrement couvert par la subvention." },
  it: { invoice: "Fattura", reminder: "Sollecito", number: "Numero fattura", date: "Data", period: "Periodo", due: "Pagabile entro", desc: "Descrizione", qty: "Quantità", unit: "Prezzo", amount: "Importo", subtotal: "Subtotale", vat: "IVA", total: "Totale", paid: "Già pagato", open: "Importo aperto", vatno: "N. IVA", nothing: "Nulla da pagare: l’importo è interamente coperto dal sussidio." },
  en: { invoice: "Invoice", reminder: "Reminder", number: "Invoice number", date: "Date", period: "Period", due: "Payable by", desc: "Description", qty: "Qty", unit: "Price", amount: "Amount", subtotal: "Subtotal", vat: "VAT", total: "Total", paid: "Already paid", open: "Open amount", vatno: "VAT no.", nothing: "Nothing to pay: the amount is fully covered by the subsidy." },
}

const ddmmyyyy = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`
const money = (minor: number) => {
  const [u, f] = minorToDecimalString(Math.abs(minor)).split(".")
  return `${minor < 0 ? "-" : ""}${u.replace(/\B(?=(\d{3})+(?!\d))/g, "'")}.${f}`
}
const qty = (q: number) => (Number.isInteger(q) ? String(q) : q.toFixed(4).replace(/0+$/, "").replace(/\.$/, ""))

/** swissqrbill address from ours (structured; building number only when known). */
function qrAddress(a: { name: string; street: string; building_number: string | null; postal_code: string; city: string; country: string }) {
  return {
    name: a.name.slice(0, 70), address: a.street.slice(0, 70), zip: a.postal_code, city: a.city.slice(0, 35), country: a.country,
    ...(a.building_number ? { buildingNumber: a.building_number } : {}),
  }
}

export function qrBillData(input: InvoicePdfInput): QRData {
  if (input.currency !== "CHF" && input.currency !== "EUR") throw new Error("QR-bills support CHF and EUR only")
  const amount = input.reminder ? input.reminder.open_minor : input.total_minor
  return {
    currency: input.currency,
    amount: amount > 0 ? Number(minorToDecimalString(amount)) : undefined,
    reference: input.reference,
    creditor: { ...qrAddress(input.creditor), account: input.account },
    ...(input.debtor ? { debtor: qrAddress(input.debtor) } : {}),
    message: `${L[input.language].invoice} ${input.invoice_number}`.slice(0, 140),
  }
}

export function renderInvoicePdf(input: InvoicePdfInput): Promise<Buffer> {
  const t = L[input.language]
  // Validated before anything is drawn (throws on a bad account / reference).
  const qrData = (input.reminder ? input.reminder.open_minor : input.total_minor) > 0 ? qrBillData(input) : null
  const pdf = new PDFDocument({ size: "A4", margin: 50, info: { Title: `${t.invoice} ${input.invoice_number}` } })
  const chunks: Buffer[] = []
  const done = new Promise<Buffer>((resolve, reject) => {
    pdf.on("data", (c: Buffer) => chunks.push(c))
    pdf.on("end", () => resolve(Buffer.concat(chunks)))
    pdf.on("error", reject)
  })

  const c = input.creditor
  pdf.font("Helvetica-Bold").fontSize(11).text(c.name, 50, 50)
  pdf.font("Helvetica").fontSize(9).text(`${c.street}${c.building_number ? ` ${c.building_number}` : ""}`).text(`${c.postal_code} ${c.city}`)
  if (input.vat?.number) pdf.text(`${t.vatno} ${input.vat.number}`)

  // Debtor in the right-hand window of a C5/C6 envelope.
  const d = input.debtor
  pdf.fontSize(10).text(input.debtor_name, 330, 140, { width: 220 })
  if (d) pdf.text(`${d.street}${d.building_number ? ` ${d.building_number}` : ""}`, { width: 220 }).text(`${d.postal_code} ${d.city}`, { width: 220 })

  const title = input.reminder ? `${input.reminder.level}. ${t.reminder}` : t.invoice
  pdf.font("Helvetica-Bold").fontSize(16).text(`${title} ${input.invoice_number}`, 50, 230)
  pdf.font("Helvetica").fontSize(9)
  const meta: [string, string][] = [[t.date, ddmmyyyy(input.issued_on)]]
  if (input.period) meta.push([t.period, `${ddmmyyyy(input.period.start)} – ${ddmmyyyy(input.period.end)}`])
  if (input.due_date) meta.push([t.due, ddmmyyyy(input.due_date)])
  let y = 260
  for (const [k, v] of meta) { pdf.text(k, 50, y).text(v, 160, y); y += 13 }

  // Lines
  y += 12
  const cols = { desc: 50, qty: 330, unit: 390, amount: 470 }
  const header = () => {
    pdf.font("Helvetica-Bold")
      .text(t.desc, cols.desc, y).text(t.qty, cols.qty, y, { width: 50, align: "right" })
      .text(t.unit, cols.unit, y, { width: 70, align: "right" }).text(`${t.amount} ${input.currency}`, cols.amount, y, { width: 75, align: "right" })
    pdf.font("Helvetica")
    y += 14
    pdf.moveTo(50, y - 3).lineTo(545, y - 3).lineWidth(0.5).stroke()
  }
  header()
  for (const l of input.lines) {
    const h = pdf.heightOfString(l.description, { width: 270 })
    if (y + h > 760) { pdf.addPage(); y = 50; header() }
    pdf.text(l.description, cols.desc, y, { width: 270 })
      .text(qty(l.quantity), cols.qty, y, { width: 50, align: "right" })
      .text(money(l.unit_price_minor), cols.unit, y, { width: 70, align: "right" })
      .text(money(l.amount_minor), cols.amount, y, { width: 75, align: "right" })
    y += Math.max(h, 11) + 4
  }
  pdf.moveTo(330, y).lineTo(545, y).stroke()
  y += 6
  const sum = (label: string, minor: number, bold = false) => {
    pdf.font(bold ? "Helvetica-Bold" : "Helvetica").text(label, cols.qty, y, { width: 135 }).text(money(minor), cols.amount, y, { width: 75, align: "right" })
    y += 14
  }
  if (input.vat) { sum(t.subtotal, input.subtotal_minor); sum(`${t.vat} ${input.vat.rate_percent} %`, input.vat.amount_minor) }
  sum(`${t.total} ${input.currency}`, input.total_minor, !input.reminder)
  if (input.reminder) {
    if (input.reminder.paid_minor > 0) sum(t.paid, -input.reminder.paid_minor)
    sum(`${t.open} ${input.currency}`, input.reminder.open_minor, true)
  }

  // Payment part: at the bottom of this page if it fits, else on a new page. An invoice with
  // nothing to pay (fully covered by a subsidy) has no payment part.
  const due = input.reminder ? input.reminder.open_minor : input.total_minor
  if (due > 0) {
    const qrBill = new SwissQRBill(qrData!, { language: input.language.toUpperCase() as "DE" | "FR" | "IT" | "EN" })
    if (!SwissQRBill.isSpaceSufficient(pdf)) pdf.addPage()
    qrBill.attachTo(pdf)
  } else {
    pdf.font("Helvetica").fontSize(9).text(t.nothing, 50, y + 16, { width: 495 })
  }
  pdf.end()
  return done
}
