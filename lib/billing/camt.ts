// ISO 20022 bank-to-customer files from Swiss banks:
//   camt.053 — account statement (BkToCstmrStmt / Stmt)
//   camt.054 — debit/credit notification (BkToCstmrDbtCdtNtfctn / Ntfctn), e.g. the QR-bill credits
// Versions .001.04 (SPS 2019 / older) to .001.08+ (SPS 2022+) are read the same way: namespaces are
// ignored, both <Sts>BOOK</Sts> and <Sts><Cd>BOOK</Cd></Sts>, both <Dbtr><Nm> and <Dbtr><Pty><Nm>.
// Only booked CREDITS that are not reversals become payments. A batch entry with several TxDtls
// becomes one payment per transaction. Amounts are parsed as exact strings (minor units).

import { createHash } from "node:crypto"
import { XMLParser } from "fast-xml-parser"
import { parseDecimalToMinor } from "./money"
import { normaliseReference } from "./reference"

export type CamtKind = "camt.053" | "camt.054"

export type CamtCredit = {
  /** Stable id of the bank transaction: the same credit in a .053 and a .054 has the same key. */
  import_key: string
  amount_minor: number
  currency: string
  booked_on: string
  /** Structured creditor reference (QRR / SCOR), normalised; null if the payer sent none. */
  reference: string | null
  payer_name: string | null
  /** Unstructured remittance text, if any. */
  message: string | null
  end_to_end_id: string | null
  account_iban: string | null
}

export type CamtResult = {
  kind: CamtKind
  credits: CamtCredit[]
  skipped: { debits: number; reversals: number; not_booked: number }
}

export class CamtParseError extends Error {}

type Node = Record<string, unknown>
const ARRAY_TAGS = new Set(["Stmt", "Ntfctn", "Ntry", "NtryDtls", "TxDtls", "Strd", "Ustrd"])

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (name) => ARRAY_TAGS.has(name),
  processEntities: true,
})

const asNode = (v: unknown): Node | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Node) : undefined)
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v])
function text(v: unknown): string | null {
  if (v === undefined || v === null) return null
  if (typeof v === "string" || typeof v === "number") return String(v).trim() || null
  const n = asNode(v)
  if (n && "#text" in n) return text(n["#text"])
  return null
}
/** Walks a path of element names; arrays take their first item. */
function at(node: unknown, ...path: string[]): unknown {
  let cur: unknown = node
  for (const key of path) {
    const n = asNode(Array.isArray(cur) ? cur[0] : cur)
    if (!n) return undefined
    cur = n[key]
  }
  return cur
}

function amountOf(v: unknown): { minor: number; currency: string } | null {
  const raw = text(v)
  const ccy = asNode(v)?.["@_Ccy"]
  if (!raw) return null
  if (typeof ccy !== "string" || !/^[A-Z]{3}$/.test(ccy)) throw new CamtParseError("Amount without a currency")
  return { minor: parseDecimalToMinor(raw), currency: ccy }
}

function statusOf(entry: Node): string | null {
  const s = entry.Sts
  return text(at(s, "Cd")) ?? text(s)
}

function dateOf(v: unknown): string | null {
  const d = text(at(v, "Dt")) ?? text(at(v, "DtTm"))
  return d ? d.slice(0, 10) : null
}

function payerName(tx: Node | undefined): string | null {
  const dbtr = at(tx, "RltdPties", "Dbtr")
  return text(at(dbtr, "Nm")) ?? text(at(dbtr, "Pty", "Nm")) ?? text(at(at(tx, "RltdPties", "UltmtDbtr"), "Nm"))
}

function referenceOf(tx: Node | undefined): string | null {
  for (const strd of asArray(at(tx, "RmtInf", "Strd"))) {
    const ref = text(at(strd, "CdtrRefInf", "Ref"))
    if (ref) return normaliseReference(ref)
  }
  return null
}

function messageOf(tx: Node | undefined): string | null {
  const parts = asArray(at(tx, "RmtInf", "Ustrd")).map(text).filter((x): x is string => !!x)
  if (parts.length) return parts.join(" ").slice(0, 500)
  for (const strd of asArray(at(tx, "RmtInf", "Strd"))) {
    const add = asArray(at(strd, "AddtlRmtInf")).map(text).filter((x): x is string => !!x)
    if (add.length) return add.join(" ").slice(0, 500)
  }
  return null
}

function fallbackKey(parts: (string | number | null)[]): string {
  return `h:${createHash("sha256").update(parts.map((p) => p ?? "").join("|")).digest("hex").slice(0, 32)}`
}

export function parseCamt(xml: string): CamtResult {
  if (!xml || !/<\s*(\w+:)?Document[\s>]/.test(xml)) throw new CamtParseError("Not an ISO 20022 camt file")
  let doc: Node
  try {
    doc = parser.parse(xml) as Node
  } catch (e) {
    throw new CamtParseError(`Unreadable XML: ${(e as Error).message}`)
  }
  const root = asNode(doc.Document)
  if (!root) throw new CamtParseError("Not an ISO 20022 camt file")

  let kind: CamtKind
  let reports: unknown[]
  if (root.BkToCstmrStmt) {
    kind = "camt.053"
    reports = asArray(asNode(root.BkToCstmrStmt)?.Stmt)
  } else if (root.BkToCstmrDbtCdtNtfctn) {
    kind = "camt.054"
    reports = asArray(asNode(root.BkToCstmrDbtCdtNtfctn)?.Ntfctn)
  } else {
    throw new CamtParseError("Only camt.053 (statement) and camt.054 (notification) files can be imported")
  }

  const credits: CamtCredit[] = []
  const skipped = { debits: 0, reversals: 0, not_booked: 0 }

  for (const report of reports) {
    const iban = text(at(report, "Acct", "Id", "IBAN"))
    for (const e of asArray(asNode(report)?.Ntry)) {
      const entry = asNode(e)
      if (!entry) continue
      if (text(entry.CdtDbtInd) !== "CRDT") { skipped.debits++; continue }
      if (text(entry.RvslInd) === "true") { skipped.reversals++; continue }
      const status = statusOf(entry)
      if (status && status !== "BOOK") { skipped.not_booked++; continue }

      const entryAmount = amountOf(entry.Amt)
      if (!entryAmount) throw new CamtParseError("Entry without an amount")
      const bookedOn = dateOf(entry.BookgDt) ?? dateOf(entry.ValDt)
      if (!bookedOn) throw new CamtParseError("Entry without a booking date")
      const entryRef = text(entry.AcctSvcrRef)

      const txs = asArray(entry.NtryDtls).flatMap((d) => asArray(asNode(d)?.TxDtls)).map(asNode).filter((t): t is Node => !!t)
      const list: (Node | undefined)[] = txs.length ? txs : [undefined]

      list.forEach((tx, i) => {
        if (tx && text(tx.CdtDbtInd) === "DBIT") { skipped.debits++; return }
        const amount = (tx && (amountOf(tx.Amt) ?? amountOf(at(tx, "AmtDtls", "TxAmt", "Amt")))) ?? (list.length === 1 ? entryAmount : null)
        if (!amount) throw new CamtParseError("Transaction without an amount")
        if (amount.minor <= 0) return
        const txRef = text(at(tx, "Refs", "AcctSvcrRef"))
        const e2e = text(at(tx, "Refs", "EndToEndId"))
        const reference = referenceOf(tx)
        const key = txRef
          ?? (entryRef ? (list.length > 1 ? `${entryRef}:${i + 1}` : entryRef) : null)
          ?? fallbackKey([iban, bookedOn, amount.minor, amount.currency, reference, e2e, i])
        credits.push({
          import_key: key,
          amount_minor: amount.minor,
          currency: amount.currency,
          booked_on: bookedOn,
          reference,
          payer_name: payerName(tx),
          message: messageOf(tx),
          end_to_end_id: e2e && e2e !== "NOTPROVIDED" ? e2e : null,
          account_iban: iban,
        })
      })
    }
  }
  return { kind, credits, skipped }
}
