import PDFDocument from "pdfkit"
import { minorToDecimalString as amount } from "@/lib/billing/money"
import type { Language, Slip } from "@/app/api/modules/payroll/payroll.types"
import { snapshot } from "./exports"

const labels = {
  de: { title: "Lohnabrechnung", confidential: "Vertraulich", base: "Grundlohn", thirteenth: "13. Monatslohn",
    children: "Kinderzulagen", withholding: "Quellensteuer", correction: "Korrektur Vormonat", gross: "Bruttolohn", net: "Nettolohn",
    ahv: "AHV / IV / EO", alv: "ALV", bvg: "BVG", nbu: "NBU", employee: "Mitarbeiter/in", hours: "Stunden" },
  fr: { title: "Fiche de salaire", confidential: "Confidentiel", base: "Salaire de base", thirteenth: "13e salaire",
    children: "Allocations familiales", withholding: "Impôt à la source", correction: "Correction du mois précédent", gross: "Salaire brut", net: "Salaire net",
    ahv: "AVS / AI / APG", alv: "AC", bvg: "LPP", nbu: "AANP", employee: "Employé(e)", hours: "heures" },
  it: { title: "Conteggio salariale", confidential: "Riservato", base: "Salario di base", thirteenth: "Tredicesima",
    children: "Assegni familiari", withholding: "Imposta alla fonte", correction: "Correzione mese precedente", gross: "Salario lordo", net: "Salario netto",
    ahv: "AVS / AI / IPG", alv: "AD", bvg: "LPP", nbu: "INP", employee: "Dipendente", hours: "ore" },
}

export function renderPayslip(slip: Slip, language: Language): Promise<Buffer> {
  const data = snapshot(slip)
  const t = labels[language]
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50, info: { Title: t.title } })
    const parts: Buffer[] = []
    doc.on("data", b => parts.push(b))
    doc.on("error", reject)
    doc.on("end", () => resolve(Buffer.concat(parts)))
    const ink = "#28241F", muted = "#6D665D"
    const text = (value: string, x: number, y: number, width: number, size: number, bold = false, right = false, colour = ink) =>
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size).fillColor(colour)
        .text(value.replace(/[\r\n]+/g, " "), x, y, { width, height: size * 1.5, ellipsis: true, align: right ? "right" : "left" })
    text(data.employer, 50, 54, 375, 13, true)
    text(t.confidential, 420, 54, 125, 10, false, true, muted)
    doc.moveTo(50, 86).lineTo(545, 86).strokeColor("#DCD6CE").stroke()
    text(t.title, 50, 110, 380, 25, true)
    text(data.month.slice(5) + "/" + data.month.slice(0, 4), 422, 116, 123, 15, true, true)
    text(t.employee, 50, 163, 495, 10, false, false, muted)
    text(data.employee, 50, 180, 495, 15, true)
    let y = 228
    function row(label: string, value: number, note = "", bold = false) {
      if (bold) doc.roundedRect(44, y - 8, 507, 29, 4).fill("#F1EEE8")
      text(label, 50, y, 337, 11, bold)
      text("CHF " + amount(value), 390, y, 155, 11, bold, true)
      if (note) { y += 15; text(note, 50, y, 485, 9, false, false, muted) }
      y += bold ? 40 : 25
    }
    for (const net of [false, true]) {
      for (const l of slip.lines) {
        if ((l.kind === "deduction" || l.applies_to === "net") !== net) continue
        const details = [l.detail, l.rate_bp != null ? amount(l.rate_bp) + "%" : "",
          l.code === "base" && data.hours != null ? data.hours + " " + t.hours : ""].filter(Boolean).join(" · ")
        row(t[l.code] + (details ? "  ·  " + details : ""), l.amount_minor, l.reason)
      }
      y += 5
      row(net ? t.net : t.gross, net ? slip.net_minor : slip.gross_minor, "", true)
    }
    doc.end()
  })
}
