import { minorToDecimalString as money } from "@/lib/billing/money"
import { csvCell } from "@/lib/csv"
import { PayrollError, type AnnualRow, type Payment, type Run, type Slip } from "@/app/api/modules/payroll/payroll.types"

export function snapshot(s: Slip) {
  const info = s.lines[0]?.snapshot
  if (!info?.employee || !info.employer || !info.month) throw new PayrollError("Missing payslip details")
  return info
}

/** Approved salary-certificate inputs, grouped by employee and currency.
 * Only numeric cells bypass the spreadsheet formula guard. */
export function annualCsv(year: string, rows: AnnualRow[], names: Map<string, string>, currencies: Map<string, string>) {
  const columns = ["base", "thirteenth", "children", "gross_correction", "ahv", "alv", "bvg", "nbu", "withholding", "net_correction"]
  const csv = [["year", "employee_id", "employee", "currency", "months_paid", ...columns, "gross", "net"].join(",")]
  for (const row of rows) {
    const totals = new Map<string, number>()
    for (const c of row.components) {
      const k = c.kind === "adjustment" ? c.applies_to + "_correction" : c.code
      if (!columns.includes(k)) throw new PayrollError("Unrecognised annual component")
      totals.set(k, (totals.get(k) ?? 0) + c.amount_minor)
    }
    const name = names.get(row.user_id)
    const currency = currencies.get(row.currency_id)
    if (!name || !currency) throw new PayrollError("Check employee and currency details for the annual export")
    csv.push([year, csvCell(row.user_id), csvCell(name.trim()), csvCell(currency), row.months_paid,
      ...columns.map(k => money(totals.get(k) ?? 0)), money(row.gross_minor), money(row.net_minor)].join(","))
  }
  return "\uFEFF" + csv.join("\r\n") + "\r\n"
}

function party(name: string) {
  // SPSText in the SIX pain.001.001.09.ch.03 schema. Refuse unsupported
  // characters instead of silently changing the beneficiary's name.
  const n = name.normalize("NFC").trim()
  if (!/^[ -~\u00a0-\u017f€ȘșȚț]{1,70}$/u.test(n) || /\p{C}/u.test(n))
    throw new PayrollError("Account names must use 1–70 characters supported by Swiss payment files")
  return "<Nm>" + n.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;") + "</Nm>"
}

const account = (iban: string) => `<Id><IBAN>${iban}</IBAN></Id>`
const agent = (iban: string) => `<FinInstnId><ClrSysMmbId><ClrSysId><Cd>CHBCC</Cd></ClrSysId><MmbId>${iban.slice(4, 9)}</MmbId></ClrSysMmbId></FinInstnId>`
const ref = (id: string) => id.replaceAll("-", "")

/** Swiss domestic CHF salary transfers. Stable IDs for repeat downloads.
 * Bank details exist only in the validated export request. */
export function pain001(run: Run, input: Payment, now = new Date()) {
  if (run.status !== "approved" || run.run_id !== input.run_id || run.month !== input.month)
    throw new PayrollError("Select an approved run")
  const payable = run.slips.filter(s => s.net_minor > 0)
  if (!payable.length || run.slips.some(s => s.net_minor < 0)) throw new PayrollError("No valid payment batch")
  const accounts = new Map(input.accounts.map(a => [a.user_id, a.iban]))
  if (accounts.size !== payable.length || accounts.size !== input.accounts.length)
    throw new PayrollError("Enter exactly one account per payable employee")
  const employer = party(snapshot(payable[0]).employer)
  const total = money(payable.reduce((n,s) => n + s.net_minor, 0))
  const control = `<NbOfTxs>${payable.length}</NbOfTxs><CtrlSum>${total}</CtrlSum>`
  const transfers = payable.map(s => {
    const iban = accounts.get(s.user_id)
    if (!iban || iban === input.debtor) throw new PayrollError("Check the employee IBANs")
    return `<CdtTrfTxInf>
<PmtId><EndToEndId>${ref(s.id)}</EndToEndId></PmtId>
<Amt><InstdAmt Ccy="CHF">${money(s.net_minor)}</InstdAmt></Amt>
<CdtrAgt>${agent(iban)}</CdtrAgt>
<Cdtr>${party(snapshot(s).employee)}</Cdtr><CdtrAcct>${account(iban)}</CdtrAcct>
<RmtInf><Ustrd>Salary ${run.month}</Ustrd></RmtInf>
</CdtTrfTxInf>`
  })
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09">
<CstmrCdtTrfInitn>
<GrpHdr><MsgId>KH${ref(run.run_id)}</MsgId><CreDtTm>${now.toISOString()}</CreDtTm>${control}<InitgPty>${employer}</InitgPty></GrpHdr>
<PmtInf><PmtInfId>KH${ref(run.run_id)}</PmtInfId><PmtMtd>TRF</PmtMtd><BtchBookg>true</BtchBookg>${control}
<PmtTpInf><CtgyPurp><Cd>SALA</Cd></CtgyPurp></PmtTpInf>
<ReqdExctnDt><Dt>${input.execution_date}</Dt></ReqdExctnDt>
<Dbtr>${employer}</Dbtr><DbtrAcct>${account(input.debtor)}</DbtrAcct><DbtrAgt>${agent(input.debtor)}</DbtrAgt>
${transfers.join("\n")}
</PmtInf></CstmrCdtTrfInitn></Document>`
}
