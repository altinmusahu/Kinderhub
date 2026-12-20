// Small A4 document builder on pdfkit for text documents (incident reports, consent forms):
// header with the Kita's name, a title, label/value rows, paragraphs, tables and signature lines,
// with page breaks. Server-only. Helvetica (WinAnsi) covers German, French and Italian.

import PDFDocument from "pdfkit"

const INK = "#28241F"
const MUTED = "#6D665D"
const RULE = "#DCD6CE"
const LEFT = 50
const WIDTH = 495
const BOTTOM = 780

export type PdfBuilder = {
  header(org: string, right?: string): void
  title(text: string, sub?: string): void
  field(label: string, value: string | null | undefined): void
  fields(pairs: [string, string | null | undefined][]): void
  section(label: string, text: string | null | undefined): void
  note(text: string): void
  table(columns: { label: string; width: number; align?: "left" | "right" }[], rows: string[][]): void
  signatures(labels: string[]): void
  footer(text: string): void
  end(): Promise<Buffer>
}

/** WinAnsi can't draw every character: replace the few that commonly appear, drop the rest. */
export function pdfSafe(text: string): string {
  return text
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'").replace(/[\u201C\u201D\u201E\u2033]/g, "\"")
    .replace(/[\u2013\u2014]/g, "-").replace(/\u2026/g, "...").replace(/[\u00A0\u202F\u2009]/g, " ")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u00FF\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u20AC]/g, "")
}

export function createPdf(title: string): PdfBuilder {
  const doc = new PDFDocument({ size: "A4", margin: LEFT, info: { Title: pdfSafe(title) } })
  const chunks: Buffer[] = []
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (c: Buffer) => chunks.push(c))
    doc.on("end", () => resolve(Buffer.concat(chunks)))
    doc.on("error", reject)
  })
  let y = LEFT
  const room = (h: number) => { if (y + h > BOTTOM) { doc.addPage(); y = LEFT } }
  const height = (text: string, width: number, size: number, bold = false) =>
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size).heightOfString(text, { width })

  return {
    header(org, right) {
      doc.font("Helvetica-Bold").fontSize(12).fillColor(INK).text(pdfSafe(org), LEFT, y, { width: 360 })
      if (right) doc.font("Helvetica").fontSize(9).fillColor(MUTED).text(pdfSafe(right), LEFT + 360, y + 2, { width: WIDTH - 360, align: "right" })
      y += 24
      doc.moveTo(LEFT, y).lineTo(LEFT + WIDTH, y).lineWidth(0.5).strokeColor(RULE).stroke()
      y += 18
    },
    title(text, sub) {
      room(50)
      doc.font("Helvetica-Bold").fontSize(18).fillColor(INK).text(pdfSafe(text), LEFT, y, { width: WIDTH })
      y += height(pdfSafe(text), WIDTH, 18, true) + 4
      if (sub) {
        const s = pdfSafe(sub)
        doc.font("Helvetica").fontSize(9.5).fillColor(MUTED).text(s, LEFT, y, { width: WIDTH })
        y += height(s, WIDTH, 9.5) + 4
      }
      y += 10
    },
    field(label, value) {
      const v = pdfSafe(value?.trim() ? value : "—")
      const h = Math.max(height(v, 345, 10), 12)
      room(h + 4)
      doc.font("Helvetica").fontSize(9).fillColor(MUTED).text(pdfSafe(label), LEFT, y + 1, { width: 140 })
      doc.font("Helvetica").fontSize(10).fillColor(INK).text(v, LEFT + 150, y, { width: 345 })
      y += h + 6
    },
    fields(pairs) { for (const [l, v] of pairs) this.field(l, v) },
    section(label, text) {
      if (!text?.trim()) return
      const t = pdfSafe(text.trim())
      room(30)
      y += 4
      doc.font("Helvetica-Bold").fontSize(10).fillColor(INK).text(pdfSafe(label), LEFT, y, { width: WIDTH })
      y += 15
      // Long text flows over pages paragraph by paragraph.
      for (const para of t.split(/\n+/)) {
        const h = height(para, WIDTH, 10)
        room(Math.min(h, 200))
        doc.font("Helvetica").fontSize(10).fillColor(INK).text(para, LEFT, y, { width: WIDTH })
        y = doc.y + 4
      }
      y += 6
    },
    note(text) {
      const t = pdfSafe(text)
      const h = height(t, WIDTH - 16, 9)
      room(h + 14)
      doc.roundedRect(LEFT, y, WIDTH, h + 10, 4).fillColor("#F1EEE8").fill()
      doc.font("Helvetica").fontSize(9).fillColor(MUTED).text(t, LEFT + 8, y + 5, { width: WIDTH - 16 })
      y += h + 18
    },
    table(columns, rows) {
      const head = () => {
        room(20)
        let x = LEFT
        for (const c of columns) {
          doc.font("Helvetica-Bold").fontSize(9).fillColor(INK).text(pdfSafe(c.label), x, y, { width: c.width - 6, align: c.align ?? "left" })
          x += c.width
        }
        y += 14
        doc.moveTo(LEFT, y - 3).lineTo(LEFT + WIDTH, y - 3).lineWidth(0.5).strokeColor(RULE).stroke()
      }
      head()
      for (const row of rows) {
        const cells = row.map(pdfSafe)
        const h = Math.max(...cells.map((c, i) => height(c, columns[i].width - 6, 9)), 11)
        if (y + h > BOTTOM) { doc.addPage(); y = LEFT; head() }
        let x = LEFT
        cells.forEach((c, i) => {
          doc.font("Helvetica").fontSize(9).fillColor(INK).text(c, x, y, { width: columns[i].width - 6, align: columns[i].align ?? "left" })
          x += columns[i].width
        })
        y += h + 5
      }
      y += 8
    },
    signatures(labels) {
      room(70)
      y += 30
      const w = (WIDTH - 20 * (labels.length - 1)) / labels.length
      labels.forEach((l, i) => {
        const x = LEFT + i * (w + 20)
        doc.moveTo(x, y).lineTo(x + w, y).lineWidth(0.5).strokeColor(INK).stroke()
        doc.font("Helvetica").fontSize(8.5).fillColor(MUTED).text(pdfSafe(l), x, y + 4, { width: w })
      })
      y += 30
    },
    footer(text) {
      room(20)
      y += 6
      doc.font("Helvetica").fontSize(8).fillColor(MUTED).text(pdfSafe(text), LEFT, y, { width: WIDTH })
      y += 14
    },
    end() {
      doc.end()
      return done
    },
  }
}
