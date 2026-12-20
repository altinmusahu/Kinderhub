"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Download, LockKeyhole, SlidersHorizontal } from "lucide-react"
import { formatMinor, minorToDecimalString } from "@/lib/billing/money"
import { payPeriodShort } from "@/lib/pay-period"
import type { Component, Entry, PersonalSlip, Run, Staff, Workspace } from "@/app/api/modules/payroll/payroll.types"
import { AdjustmentDialog, FormDialog, PaymentDialog, RateDialog, TermsDialog } from "./PayrollForms"
import { errorText, period, request, saveFile } from "./api"
import css from "./payroll.module.css"

type Access = "none" | "view" | "edit" | "full"
const labels: Record<Component, string> = { base: "Base pay", thirteenth: "13th salary", children: "Child allowances",
  ahv: "AHV", alv: "ALV", bvg: "BVG", nbu: "NBU", withholding: "Withholding tax", correction: "Correction" }

function PdfLinks({ id, month }: { id: string; month: string }) {
  const [error, setError] = useState("")
  return <div className={css.actions}>
    <Download size={14} aria-hidden />
    {["de", "fr", "it"].map(lang => <button key={lang} type="button" className="kh-btn"
      aria-label={`Download ${period(month)} payslip in ${lang.toUpperCase()}`} onClick={() => {
        setError("")
        saveFile(`/payslips/${id}?lang=${lang}`, `payslip-${month}-${lang}.pdf`).catch(e => setError(errorText(e)))
      }}>{lang.toUpperCase()}</button>)}
    {error && <span role="alert">{error}</span>}
  </div>
}

function usePayroll<T>(path: string) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState("")
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let cancelled = false
    request(path).then(r => r.json()).then(d => { if (!cancelled) setData(d) })
      .catch(e => { if (!cancelled) setError(errorText(e)) })
    return () => { cancelled = true }
  }, [path, revision])
  const reload = () => { setData(null); setError(""); setRevision(v => v + 1) }
  const loading = error ? <div className={css.error} role="alert">{error} <button className="kh-btn" onClick={reload}>Retry</button></div>
    : <p className={css.note} role="status">Loading…</p>
  return { data, reload, loading }
}

function Personal({ year }: { year: string }) {
  const { data, loading } = usePayroll<PersonalSlip[]>("/mine?year=" + year)
  if (!data) return loading
  if (!data.length) return <p className={css.note}>No approved payslips for {year} yet. They’ll appear here after approval.</p>
  return <div className={"kh-card " + css.list}>{data.map(s => <div className={css.row} key={s.id}>
    <strong>{period(s.month)}</strong>
    <span>Gross · {formatMinor(s.gross_minor)}</span>
    <strong>Net · {formatMinor(s.net_minor)}</strong>
    <PdfLinks id={s.id} month={s.month} />
  </div>)}</div>
}

function Summary({ values }: { values: [string, string | number][] }) {
  return <div className={css.stats}>
    {values.map(([label, value]) => <div key={label} className="kh-card kh-stat-card">
      <div className="kh-stat-label">{label}</div>
      <div className="kh-stat-value-row"><strong className="kh-stat-value">{value}</strong></div>
    </div>)}
  </div>
}

function Review({ run, level, reload }: { run: Run; level: Access; reload: () => void }) {
  const [dialog, setDialog] = useState<"discard" | "approve" | "payment" | null>(null)
  const approved = run.status === "approved"
  const gross = run.slips.reduce((n,s) => n + s.gross_minor, 0)
  const net = run.slips.reduce((n,s) => n + s.net_minor, 0)
  const close = () => setDialog(null)
  return <>
    <Summary values={[["Payslips", run.slips.length], ["Gross pay", formatMinor(gross)], ["Net pay", formatMinor(net)]]} />
    <div className={css.bar}>
      <div className={css.actions}>
        <h2 className={css.title}>{period(run.month)}</h2>
        <span className={css.badge + (approved ? "" : " " + css.draft)}>{approved ? "Approved" : "Draft"}</span>
        {approved && run.approved_at && <span className={css.muted}>
          <LockKeyhole size={12} /> {new Date(run.approved_at).toLocaleDateString("en-GB", { timeZone: "Europe/Zurich" })}
        </span>}
      </div>
      <div className={css.actions}>
        {!approved && level !== "view" && <button className="kh-btn" onClick={() => setDialog("discard")}>Discard draft</button>}
        {!approved && level === "full" && <button className="kh-btn kh-btn--primary" disabled={!run.slips.length} onClick={() => setDialog("approve")}>Approve payroll</button>}
        {approved && level === "full" && <button className="kh-btn kh-btn--primary" disabled={!net} onClick={() => setDialog("payment")}><Download size={14} />Payment file</button>}
      </div>
    </div>
    <p className={css.note}>{approved ? "Approved amounts are locked. Add corrections in the following month." :
      "Review the lines below before approval. To change amounts, discard the draft and recalculate. Employees can only access approved payslips."}</p>
    <div className={"kh-card " + css.list}>
      {run.slips.map(s => <div className={css.row} key={s.id}>
        <strong>{s.lines[0].snapshot?.employee}</strong>
        <span>Gross · {formatMinor(s.gross_minor)}</span>
        <strong>Net · {formatMinor(s.net_minor)}</strong>
        {approved ? <PdfLinks id={s.id} month={run.month} /> : <span className={css.muted}>Awaiting approval</span>}
        <details>
          <summary>Pay breakdown</summary>
          {s.lines.map((l,i) => <div key={i} className={css.line}>
            <span>{labels[l.code]} {l.detail} {l.rate_bp != null && minorToDecimalString(l.rate_bp) + "%"}
              {l.snapshot?.hours != null && " · " + l.snapshot.hours + " hours"}
              {l.reason && ` · ${l.applies_to} · ${l.reason}`}</span>
            <span className={css.amount}>{formatMinor(l.amount_minor)}</span>
          </div>)}
        </details>
      </div>)}
    </div>
    {dialog === "payment" && <PaymentDialog run={run} close={close} />}
    {(dialog === "approve" || dialog === "discard") && <FormDialog title={dialog === "approve" ? "Approve payroll?" : "Discard this draft?"}
      label={dialog === "approve" ? "Approve and publish" : "Discard draft"} danger={dialog === "discard"} close={close} submit={async () => {
        await request(dialog === "approve" ? "/approve" : "", dialog === "approve" ? "POST" : "DELETE", { run_id: run.run_id, month: run.month })
        reload()
      }}>
      <p>{period(run.month)} · {run.slips.length} payslips · {formatMinor(net)} net</p>
      <p>{dialog === "approve" ? "This permanently locks the run and makes each payslip available to its employee. No payments are sent." :
        "This removes draft payslips, hours and corrections for this month. Salary records and employment terms stay in place."}</p>
    </FormDialog>}
  </>
}

function Monthly({ month, level }: { month: string; level: Access }) {
  const { data, loading, reload } = usePayroll<Workspace>("?month=" + month)
  const [ratesOpen, setRatesOpen] = useState(false)
  const [terms, setTerms] = useState<Staff | null>(null)
  const [adjust, setAdjust] = useState<Staff | null>(null)
  const [edits, setEdits] = useState<Record<string, Partial<Entry> & { include?: boolean }>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const year = month.slice(0,4)
  const edit = level === "edit" || level === "full"
  if (!data) return loading
  const { staff, run, rates } = data
  const change = (id: string, patch: Partial<Entry> & { include?: boolean }) => setEdits(v => ({ ...v, [id]: { ...v[id], ...patch } }))
  const eligible = (p: Staff) => p.salary ? p.currency === "CHF" : !p.terms && !!edits[p.user_id]?.adjustments?.length
  const selected = (p: Staff) => eligible(p) && (edits[p.user_id]?.include ?? p.active)
  const included = staff.filter(selected)
  const missing = included.filter(p => p.salary?.pay_period === "hourly" && edits[p.user_id]?.hours == null)
  function saved() { setTerms(null); setRatesOpen(false); setError(""); reload() }
  async function draft() {
    setBusy(true)
    setError("")
    try {
      const entries = included.map(p => ({ user_id: p.user_id, hours: edits[p.user_id]?.hours ?? null, adjustments: edits[p.user_id]?.adjustments ?? [] }))
      await request("", "POST", { month, entries })
      setEdits({})
      reload()
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  return <>
    <div className={css.bar}>
      <span className={css.muted}>{data.employer} · CHF</span>
      <div className={css.actions}>
        {!run && <span className={css.badge + (rates.confirmed ? "" : " " + css.draft)}>{year} rates {rates.confirmed ? "confirmed" : "unconfirmed"}</span>}
        {level === "full" && <>
          {!run && <button className="kh-btn" onClick={() => setRatesOpen(true)}><SlidersHorizontal size={14} /> Annual rates</button>}
          <button className="kh-btn" onClick={() => {
            setError("")
            saveFile("/annual?year=" + year, "salary-certificate-data-" + year + ".csv").catch(e => setError(errorText(e)))
          }}><Download size={14} /> {year} salary data</button>
        </>}
      </div>
    </div>
    {error && <p className={css.error} role="alert">{error}</p>}
    {run ? <Review run={run} reload={reload} level={level} /> : <>
      <Summary values={[["Selected staff", included.length], ["Hours needed", missing.length], ["Missing salary", staff.filter(p => p.terms && !p.salary).length]]} />
      {!rates.confirmed && <p className={css.note}>A manager with full Payroll access must review and confirm the {year} rates before drafting.</p>}
      <div className={css.bar}>
        <h2 className={css.title}>Prepare payslips</h2>
        {edit && <button className="kh-btn kh-btn--primary" disabled={busy || !rates.confirmed || !included.length || !!missing.length} onClick={draft}>
          {busy ? "Calculating…" : "Create draft"}
        </button>}
      </div>
      <p className={css.muted}>We use the last salary effective in the month at the contracted workload. Check partial months manually. The 13th salary is paid monthly, included in annual amounts and added to monthly or hourly wages. Deductions use flat rates on gross pay.</p>
      <div className={"kh-card " + css.list}>
        {!staff.length && <p className={css.panel}>No employment records for {period(month)}.</p>}
        {staff.map(p => {
          const e = edits[p.user_id]
          const hourly = p.salary?.pay_period === "hourly"
          return <div className={css.row} key={p.user_id}>
            <label className={css.check}><input type="checkbox" checked={selected(p)} disabled={busy || !edit || !eligible(p)}
              onChange={ev => change(p.user_id, { include: ev.target.checked })} />
              <strong>{p.name}{!p.active && " · Inactive"}</strong></label>
            <div>
              {p.salary ? <>{p.currency} {Number(p.salary.salary).toFixed(2)} {payPeriodShort(p.salary.pay_period)}{p.currency !== "CHF" && " · CHF required"}</> :
                p.terms ? <Link href={`/dashboard/staff/${p.user_id}?tab=Salary`}>Salary missing</Link> : "Correction only"}
              <p className={css.muted}>{[p.employment_percentage && p.employment_percentage + "%",
                p.terms?.thirteenth_salary && "13th salary", p.terms?.withholding_tax && p.terms.withholding_canton + " " + p.terms.withholding_code,
                p.terms?.children_allowances && p.terms.children_allowances + " allowances"].filter(Boolean).join(" · ")}</p>
            </div>
            <div>{hourly && <label>Paid hours<input className="kh-input" type="number" step="0.01" min={0} max={744} disabled={!edit || busy || !selected(p)}
              value={e?.hours ?? ""} placeholder="0.00" onChange={ev => change(p.user_id, { hours: ev.target.value === "" ? null : ev.target.valueAsNumber })} /></label>}
              {!!e?.adjustments?.length && <span className={css.muted}>{e.adjustments.length} correction(s)</span>}
            </div>
            <div className={css.actions}>
              {edit && p.terms && <button className="kh-btn" disabled={busy} onClick={() => setTerms(p)}>Terms</button>}
              {edit && p.previous && (p.currency === "CHF" || !p.terms) && <button className="kh-btn" disabled={busy} onClick={() => setAdjust(p)}>Correct</button>}
            </div>
          </div>
        })}
      </div>
      {ratesOpen && <RateDialog rates={rates} year={year} close={() => setRatesOpen(false)} saved={saved} />}
      {terms && <TermsDialog person={terms} close={() => setTerms(null)} saved={saved} />}
      {adjust && <AdjustmentDialog month={month} person={adjust} current={edits[adjust.user_id]?.adjustments ?? []}
        close={() => setAdjust(null)} save={adjustments => {
          change(adjust.user_id, { adjustments, include: !!adjust.salary || adjustments.length > 0 })
          setAdjust(null)
        }} />}
    </>}
    <p className={css.muted}>For payslips and data exports only. This tool does not certify payroll or submit Swissdec reports.</p>
  </>
}

export function PayrollBoard({ today, level }: { today: string; level: Access }) {
  const [mine, setMine] = useState(level === "none")
  const [month, setMonth] = useState(today.slice(0,7))
  const year = month.slice(0,4)
  return <div className={css.board}>
    <div className={css.bar}>
      {level !== "none" ? <div className="kh-tabs">
        <button className={"kh-tab" + (!mine ? " kh-tab--active" : "")} onClick={() => setMine(false)}>Monthly payroll</button>
        <button className={"kh-tab" + (mine ? " kh-tab--active" : "")} onClick={() => setMine(true)}>My payslips</button>
      </div> : <h2 className={css.title}>Approved payslips</h2>}
      {mine ? <select aria-label="Payslip year" value={year} className="kh-input" onChange={e => setMonth(e.target.value + month.slice(4))}>
        {Array.from({ length: 100 }, (_,i) => 2099 - i).map(y => <option key={y}>{y}</option>)}
      </select> : <input type="month" aria-label="Payroll month" className="kh-input" min="2000-01" max="2099-12" value={month}
        onChange={e => { if (e.target.validity.valid && e.target.value) setMonth(e.target.value) }} />}
    </div>
    {mine ? <Personal year={year} key={year} /> : <Monthly key={month} month={month} level={level} />}
  </div>
}
