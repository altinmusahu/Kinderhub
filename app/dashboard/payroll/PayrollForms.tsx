"use client"

import { useState, type FormEvent, type ReactNode } from "react"
import { Plus, Trash2 } from "lucide-react"
import { Modal, MBtn, MDateInput } from "@/components/ui/Modal"
import { formatMinor, minorToDecimalString as decimal, parseDecimalToMinor } from "@/lib/billing/money"
import { localToday } from "@/lib/zurich-time"
import { previousMonth } from "@/lib/payroll/calculate"
import type { Entry, Rates, Run, Staff } from "@/app/api/modules/payroll/payroll.types"
import { errorText, period, request, saveFile } from "./api"
import css from "./payroll.module.css"

type DialogProps = { close: () => void; saved: () => void }
type Adjustments = Entry["adjustments"]

export function FormDialog({ title, close, label, submit, children, danger }: {
  title: string; close: () => void; label: string; submit: (values: FormData) => Promise<void>; children: ReactNode; danger?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try { await submit(new FormData(e.currentTarget)) }
    catch (e) { setError(errorText(e)); setBusy(false) }
  }
  return <Modal open onClose={() => !busy && close()} title={title}>
    <form className={css.form} onSubmit={send} autoComplete="off">
      {children}
      {error && <p role="alert" className={css.error}>{error}</p>}
      <div className="kh-modal-footer">
        <MBtn variant="ghost" disabled={busy} onClick={close}>Cancel</MBtn>
        <MBtn variant={danger ? "danger" : "primary"} type="submit" disabled={busy}>{busy ? "Working…" : label}</MBtn>
      </div>
    </form>
  </Modal>
}

const read = (fd: FormData, name: string) => String(fd.get(name) ?? "").trim()
const amount = (fd: FormData, name: string) => parseDecimalToMinor(read(fd, name))

function Decimal({ name, label, value, signed, percent }: { name: string; label: string; value?: number; signed?: boolean; percent?: boolean }) {
  return <label>{label}<input className="kh-input" type="number" name={name} step="0.01" min={signed ? undefined : 0}
    max={percent ? 100 : undefined} required defaultValue={value === undefined ? "" : decimal(value)} /></label>
}

export function RateDialog({ rates, year, close, saved }: DialogProps & { rates: Rates; year: string }) {
  const [rows, setRows] = useState<{ id: number; code: string; canton: string; rate_bp: number }[]>(rates.withholding.map((w,i) => ({ ...w, id: i })))
  return <FormDialog title={`Rates for ${year}`} close={close} label="Confirm rates" submit={async fd => {
    const values = { confirmed: true, ahv_bp: amount(fd, "ahv"), alv_bp: amount(fd, "alv"),
      bvg_bp: amount(fd, "bvg"), nbu_bp: amount(fd, "nbu"), child_allowance_minor: amount(fd, "children"),
      withholding: rows.map(r => ({ canton: read(fd, "c" + r.id).toUpperCase(), code: read(fd, "k" + r.id), rate_bp: amount(fd, "r" + r.id) })) }
    await request("/rates", "PUT", { year, rates: values })
    saved()
  }}>
    <p className={css.note}>Enter employee deductions as percentages of gross pay. Starting values are examples. Check all rates for this year with your payroll adviser.</p>
    <div className="kh-field-grid">
      {(["ahv", "alv", "bvg", "nbu"] as const).map(k =>
        <Decimal name={k} label={k.toUpperCase() + " (%)"} value={rates[`${k}_bp`]} percent key={k} />)}
    </div>
    <Decimal name="children" label="Monthly allowance per child (CHF)" value={rates.child_allowance_minor} />
    <div className={css.bar}><strong>Withholding tax</strong>
      <button className="kh-btn" type="button" onClick={() => setRows([...rows, { id: (rows.at(-1)?.id ?? -1) + 1, canton: "", code: "", rate_bp: 0 }])}>
        <Plus size={14} /> Add rate</button>
    </div>
    {rows.map(r => <div key={r.id} className={css.tax}>
      <label>Canton<input className="kh-input" required maxLength={2} name={"c" + r.id} defaultValue={r.canton} /></label>
      <label>Code<input className="kh-input" required name={"k" + r.id} defaultValue={r.code} /></label>
      <Decimal name={"r" + r.id} label="Rate (%)" value={r.rate_bp} percent />
      <button className="kh-btn" type="button" aria-label="Remove rate" onClick={() => setRows(rows.filter(t => t.id !== r.id))}><Trash2 size={15} /></button>
    </div>)}
    <label className={css.check}><input required type="checkbox" />I have reviewed and confirmed these rates for {year}.</label>
  </FormDialog>
}

export function TermsDialog({ person, close, saved }: DialogProps & { person: Staff }) {
  const t = person.terms!
  const [tax, setTax] = useState(t.withholding_tax)
  return <FormDialog title={"Payroll terms · " + person.name} label="Save terms" close={close} submit={async fd => {
    const terms = { thirteenth_salary: fd.has("extra"), children_allowances: Number(read(fd, "children")),
      withholding_tax: tax, withholding_canton: tax ? read(fd, "canton").toUpperCase() : null,
      withholding_code: tax ? read(fd, "code") : null }
    await request("/terms", "PUT", { terms, work_id: person.work_id, user_id: person.user_id })
    saved()
  }}>
    <p className={css.muted}>These terms apply to this employment record from {person.start_date?.split("-").reverse().join("/")}. Approved payslips stay unchanged.</p>
    <label className={css.check}><input name="extra" type="checkbox" defaultChecked={t.thirteenth_salary} />Pay 13th salary monthly</label>
    <label>Number of child allowances<input type="number" className="kh-input" min="0" max="100" required name="children" defaultValue={t.children_allowances} /></label>
    <label className={css.check}><input type="checkbox" checked={tax} onChange={e => setTax(e.target.checked)} />Withhold tax</label>
    {tax && <div className="kh-field-grid">
      <label>Canton<input className="kh-input" required name="canton" maxLength={2} placeholder="ZH" defaultValue={t.withholding_canton ?? ""} /></label>
      <label>Tax code<input className="kh-input" required name="code" defaultValue={t.withholding_code ?? ""} /></label>
    </div>}
  </FormDialog>
}

export function AdjustmentDialog({ month, person, current, close, save }: {
  month: string; person: Staff; current: Adjustments; close: () => void; save: (a: Adjustments) => void
}) {
  const [rows, setRows] = useState(current.length ? current.map((_,i) => i) : [0])
  return <FormDialog title={"Corrections · " + person.name} label="Apply to draft" close={close} submit={async fd => {
    const changes = rows.map(i => ({ corrects_payslip_id: person.previous!.id,
      applies_to: read(fd, "type" + i) as "gross" | "net", amount_minor: amount(fd, "amount" + i), reason: read(fd, "reason" + i) }))
    if (changes.some(a => !a.amount_minor || !a.reason)) throw new Error("Provide a signed amount and reason.")
    save(changes)
  }}>
    <p className={css.note}>Correct {period(previousMonth(month))} on the {period(month)} payslip. Negative amounts reduce pay. Net corrections apply after deductions.</p>
    {rows.map(i => <div className={css.stack} key={i}>
      <div className="kh-field-grid">
        <label>Applies to<select className="kh-input" name={"type" + i} defaultValue={current[i]?.applies_to}>
          <option value="gross">Gross</option><option value="net">Net</option>
        </select></label>
        <Decimal name={"amount" + i} label="Amount (CHF)" value={current[i]?.amount_minor} signed />
      </div>
      <label>Reason on payslip<input className="kh-input" name={"reason" + i} required maxLength={80} defaultValue={current[i]?.reason} /></label>
      <button type="button" className="kh-btn" onClick={() => setRows(rows.filter(r => r !== i))}>Remove correction</button>
    </div>)}
    {rows.length < 6 && <button className="kh-btn" type="button" onClick={() => setRows([...rows, Math.max(current.length, (rows.at(-1) ?? -1) + 1)])}>Add correction</button>}
  </FormDialog>
}

export function PaymentDialog({ run, close }: { run: Run; close: () => void }) {
  const [date, setDate] = useState(localToday())
  const payable = run.slips.filter(s => s.net_minor > 0)
  return <FormDialog title="Salary payments" close={close} label="Download XML" submit={async fd => {
    await saveFile("/payment", "pain.001-" + run.month + ".xml", { month: run.month, run_id: run.run_id,
      execution_date: date, debtor: read(fd, "debtor"), accounts: payable.map(s => ({ user_id: s.user_id, iban: read(fd, s.id) })) })
    close()
  }}>
    <p className={css.note}>Enter ordinary Swiss or Liechtenstein IBANs. Kinderhub creates a pain.001 file for your bank and does not send payments or retain these accounts. Check for duplicate payments before uploading.</p>
    <label>Execution date<MDateInput value={date} onChange={setDate} required /></label>
    <label>Employer IBAN · {payable[0]?.lines[0].snapshot?.employer}<input className="kh-input" name="debtor" required /></label>
    {payable.map(s => <label key={s.id}>{s.lines[0].snapshot?.employee} · {formatMinor(s.net_minor)}
      <input name={s.id} className="kh-input" placeholder="Employee IBAN" required />
    </label>)}
  </FormDialog>
}
