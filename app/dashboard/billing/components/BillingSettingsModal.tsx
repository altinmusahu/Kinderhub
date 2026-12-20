"use client"

import { useEffect, useState } from "react"
import { Modal, MBtn, MField, MGrid, MInput, MSection, MSelect, MToggle } from "@/components/ui/Modal"
import { formatInvoiceNumber } from "@/lib/billing/numbering"
import { INVOICE_LANGUAGES, type BillingRules, type BillingSettings, type CreditorAddress, type DunningSettings } from "@/lib/billing/settings"
import { ErrorBanner, api, errText, toDecimal, toMinor } from "./billing-ui"

type Loaded = { billing: BillingSettings; rules: BillingRules; dunning: DunningSettings; resolved: { creditor: CreditorAddress | null; creditor_from_legal: boolean } }
const TABS = ["Invoice", "Run rules", "Reminders", "Accounting"] as const
const LANG: Record<string, string> = { de: "German", fr: "French", it: "Italian", en: "English" }
const emptyCreditor: CreditorAddress = { name: "", street: "", building_number: null, postal_code: "", city: "", country: "CH" }

export function BillingSettingsModal({ open, onClose, canManage }: { open: boolean; onClose: () => void; canManage: boolean }) {
  const [tab, setTab] = useState<typeof TABS[number]>("Invoice")
  const [data, setData] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  // Money fields are edited as text.
  const [mealPrice, setMealPrice] = useState("")
  const [fees, setFees] = useState(["", "", ""])

  useEffect(() => {
    if (!open) return
    let alive = true
    api<Loaded>("/api/billing/settings")
      .then((d) => {
        if (!alive) return
        setData(d); setError(null)
        setMealPrice(toDecimal(d.rules.meals.price_per_day_minor))
        setFees(d.dunning.levels.map((l) => toDecimal(l.fee_minor)))
      })
      .catch((e) => { if (alive) setError(errText(e)) })
    return () => { alive = false }
  }, [open])

  if (!open) return null
  const b = data?.billing
  const setB = (patch: Partial<BillingSettings>) => data && setData({ ...data, billing: { ...data.billing, ...patch } })
  const setR = (patch: Partial<BillingRules>) => data && setData({ ...data, rules: { ...data.rules, ...patch } })
  const setLevel = (i: number, patch: Partial<DunningSettings["levels"][number]>) => {
    if (!data) return
    const levels = data.dunning.levels.map((l, j) => (j === i ? { ...l, ...patch } : l)) as DunningSettings["levels"]
    setData({ ...data, dunning: { ...data.dunning, levels } })
  }
  const creditor = b?.creditor

  async function save() {
    if (!data) return
    const meal = toMinor(mealPrice)
    const feeMinor = fees.map(toMinor)
    if (meal === null || feeMinor.some((f) => f === null)) { setError("Check the amounts"); return }
    setBusy(true); setError(null); setSaved(false)
    try {
      await api("/api/billing/settings", "PUT", {
        billing: { ...data.billing, iban: data.billing.iban || null, qr_iban: data.billing.qr_iban || null, vat: { ...data.billing.vat, number: data.billing.vat.number || null } },
        rules: { ...data.rules, meals: { ...data.rules.meals, price_per_day_minor: meal } },
        dunning: { ...data.dunning, levels: data.dunning.levels.map((l, i) => ({ ...l, fee_minor: feeMinor[i] })) },
      })
      setSaved(true)
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }

  let preview = ""
  try { if (b) preview = formatInvoiceNumber(b.numbering, new Date().getFullYear(), 1) } catch { preview = "—" }

  return (
    <Modal open onClose={onClose} width={760} title="Billing settings" sub="Creditor, QR-bill account, numbering, run rules and reminders"
      footerLeft={saved ? <span style={{ fontSize: 12, color: "#3A8C50" }}>Saved</span> : undefined}
      footer={<><MBtn variant="ghost" onClick={onClose}>Close</MBtn>{canManage && <MBtn disabled={busy || !data} onClick={save}>Save</MBtn>}</>}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="kh-tabs" role="tablist" style={{ overflowX: "auto" }}>
          {TABS.map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} className={`kh-tab${tab === t ? " kh-tab--active" : ""}`} onClick={() => setTab(t)}>{t}</button>)}
        </div>
        <ErrorBanner error={error} />
        {!data && !error && <div style={{ fontSize: 13, color: "var(--kh-ink-400)" }}>Loading…</div>}
        {data && b && (
          <fieldset disabled={!canManage} style={{ border: 0, padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 14 }}>
            {tab === "Invoice" && (
              <>
                <MSection title="Creditor" desc={creditor ? "Own address for invoices" : data.resolved.creditor ? `From Legal & registration: ${data.resolved.creditor.name}, ${data.resolved.creditor.street} ${data.resolved.creditor.building_number ?? ""}, ${data.resolved.creditor.postal_code} ${data.resolved.creditor.city}` : "Legal & registration is incomplete: enter the address here"}>
                  <MToggle on={!!creditor} title="Use a different creditor address" onChange={(v) => setB({ creditor: v ? (data.resolved.creditor ?? emptyCreditor) : null })} />
                  {creditor && (
                    <MGrid>
                      <MField label="Name" required colSpan={2}><MInput value={creditor.name} onChange={(e) => setB({ creditor: { ...creditor, name: e.target.value } })} /></MField>
                      <MField label="Street" required><MInput value={creditor.street} onChange={(e) => setB({ creditor: { ...creditor, street: e.target.value } })} /></MField>
                      <MField label="No." optional><MInput value={creditor.building_number ?? ""} onChange={(e) => setB({ creditor: { ...creditor, building_number: e.target.value || null } })} /></MField>
                      <MField label="Postcode" required><MInput value={creditor.postal_code} onChange={(e) => setB({ creditor: { ...creditor, postal_code: e.target.value } })} /></MField>
                      <MField label="City" required><MInput value={creditor.city} onChange={(e) => setB({ creditor: { ...creditor, city: e.target.value } })} /></MField>
                      <MField label="Country (2 letters)" required><MInput maxLength={2} value={creditor.country} onChange={(e) => setB({ creditor: { ...creditor, country: e.target.value.toUpperCase() } })} /></MField>
                    </MGrid>
                  )}
                </MSection>
                <MSection title="Account" desc="With a QR-IBAN invoices carry a QR reference (QRR); otherwise a creditor reference (SCOR) with the IBAN">
                  <MGrid>
                    <MField label="IBAN" optional><MInput value={b.iban ?? ""} onChange={(e) => setB({ iban: e.target.value.toUpperCase() })} placeholder="CH.." /></MField>
                    <MField label="QR-IBAN" optional><MInput value={b.qr_iban ?? ""} onChange={(e) => setB({ qr_iban: e.target.value.toUpperCase() })} placeholder="CH..3 0000…" /></MField>
                  </MGrid>
                </MSection>
                <MSection title="Invoices">
                  <MGrid>
                    <MField label="Number format" hint={`{YYYY} {YY} {SEQ:5} — next: ${preview}`}><MInput value={b.numbering.format} onChange={(e) => setB({ numbering: { ...b.numbering, format: e.target.value } })} /></MField>
                    <MField label="Sequence restarts">
                      <MSelect value={b.numbering.reset} onChange={(e) => setB({ numbering: { ...b.numbering, reset: e.target.value as "yearly" | "never" } })}>
                        <option value="yearly">Every year</option><option value="never">Never</option>
                      </MSelect>
                    </MField>
                    <MField label="Payment terms"><MInput suf="days" inputMode="numeric" value={String(b.payment_terms_days)} onChange={(e) => setB({ payment_terms_days: Number(e.target.value.replace(/\D/g, "") || 0) })} /></MField>
                    <MField label="Invoice language">
                      <MSelect value={b.language} onChange={(e) => setB({ language: e.target.value as BillingSettings["language"] })}>
                        {INVOICE_LANGUAGES.map((l) => <option key={l} value={l}>{LANG[l]}</option>)}
                      </MSelect>
                    </MField>
                  </MGrid>
                  <MToggle on={b.vat.enabled} title="Charge VAT" desc="Childcare is usually exempt from VAT in Switzerland" onChange={(v) => setB({ vat: { ...b.vat, enabled: v } })} />
                  {b.vat.enabled && (
                    <MGrid>
                      <MField label="VAT rate"><MInput suf="%" inputMode="decimal" value={String(b.vat.rate_percent)} onChange={(e) => setB({ vat: { ...b.vat, rate_percent: Number(e.target.value.replace(",", ".")) || 0 } })} /></MField>
                      <MField label="VAT number" optional><MInput value={b.vat.number ?? ""} placeholder="CHE-123.456.789 MWST" onChange={(e) => setB({ vat: { ...b.vat, number: e.target.value } })} /></MField>
                    </MGrid>
                  )}
                </MSection>
              </>
            )}
            {tab === "Run rules" && (
              <>
                <MSection title="Sibling discount" desc="On the care lines of the second and further children (highest fee first)">
                  <MToggle on={data.rules.sibling_discount.enabled} title="Sibling discount" onChange={(v) => setR({ sibling_discount: { ...data.rules.sibling_discount, enabled: v } })} />
                  <MGrid>
                    <MField label="2nd child"><MInput suf="%" inputMode="decimal" value={String(data.rules.sibling_discount.second_child_percent)} onChange={(e) => setR({ sibling_discount: { ...data.rules.sibling_discount, second_child_percent: Number(e.target.value) || 0 } })} /></MField>
                    <MField label="3rd and further"><MInput suf="%" inputMode="decimal" value={String(data.rules.sibling_discount.third_plus_percent)} onChange={(e) => setR({ sibling_discount: { ...data.rules.sibling_discount, third_plus_percent: Number(e.target.value) || 0 } })} /></MField>
                  </MGrid>
                </MSection>
                <MSection title="Long absences" desc="Credit on the next invoice for booked days absent in a row (from attendance)">
                  <MToggle on={data.rules.absence.enabled} title="Credit long absences" onChange={(v) => setR({ absence: { ...data.rules.absence, enabled: v } })} />
                  <MGrid>
                    <MField label="From"><MInput suf="booked days in a row" inputMode="numeric" value={String(data.rules.absence.min_consecutive_days)} onChange={(e) => setR({ absence: { ...data.rules.absence, min_consecutive_days: Number(e.target.value.replace(/\D/g, "")) || 1 } })} /></MField>
                    <MField label="Credit"><MInput suf="% of the day value" inputMode="decimal" value={String(data.rules.absence.credit_percent)} onChange={(e) => setR({ absence: { ...data.rules.absence, credit_percent: Number(e.target.value) || 0 } })} /></MField>
                  </MGrid>
                </MSection>
                <MSection title="Meals" desc="Charged per booked day; 0 = no meal line">
                  <MField label="Price per day"><MInput pre="CHF" inputMode="decimal" value={mealPrice} onChange={(e) => setMealPrice(e.target.value)} /></MField>
                  {(["full", "half_am", "half_pm"] as const).map((d) => (
                    <MToggle key={d} on={data.rules.meals.on.includes(d)} title={{ full: "Full days", half_am: "Mornings", half_pm: "Afternoons" }[d]}
                      onChange={(v) => setR({ meals: { ...data.rules.meals, on: v ? [...data.rules.meals.on, d] : data.rules.meals.on.filter((x) => x !== d) } })} />
                  ))}
                </MSection>
              </>
            )}
            {tab === "Reminders" && (
              <>
                <MToggle on={data.dunning.enabled} title="Send payment reminders" desc="Daily: next level by email to the parents, fee added to the invoice"
                  onChange={(v) => setData({ ...data, dunning: { ...data.dunning, enabled: v } })} />
                <div style={{ fontSize: 12, color: "var(--kh-ink-400)" }}>Placeholders: {"{{family}} {{invoice_number}} {{open_amount}} {{due_date}} {{fee}} {{iban}} {{reference}} {{creditor}}"}</div>
                {data.dunning.levels.map((l, i) => (
                  <MSection key={i} idx={String(i + 1)} title={`Level ${i + 1}`}>
                    <MGrid>
                      <MField label="Days after due date"><MInput inputMode="numeric" value={String(l.days_after_due)} onChange={(e) => setLevel(i, { days_after_due: Number(e.target.value.replace(/\D/g, "")) || 0 })} /></MField>
                      <MField label="Fee"><MInput pre="CHF" inputMode="decimal" value={fees[i]} onChange={(e) => setFees(fees.map((f, j) => (j === i ? e.target.value : f)))} /></MField>
                      <MField label="Subject" colSpan={2}><MInput value={l.subject} onChange={(e) => setLevel(i, { subject: e.target.value })} /></MField>
                      <MField label="Text" colSpan={2}>
                        <textarea className="kh-input" rows={6} value={l.body} onChange={(e) => setLevel(i, { body: e.target.value })}
                          style={{ width: "100%", padding: "9px 11px", border: "1px solid var(--kh-border)", borderRadius: 8, fontSize: 13, fontFamily: "inherit" }} />
                      </MField>
                    </MGrid>
                  </MSection>
                ))}
              </>
            )}
            {tab === "Accounting" && (
              <MSection title="Accounts for the CSV journal" desc="Swiss SME chart of accounts by default">
                <MGrid>
                  {([["receivables_account", "Receivables"], ["revenue_account", "Revenue"], ["bank_account", "Bank"], ["vat_account", "VAT owed"], ["fees_account", "Reminder fees"]] as const).map(([k, label]) => (
                    <MField key={k} label={label}><MInput value={b.accounting[k]} onChange={(e) => setB({ accounting: { ...b.accounting, [k]: e.target.value } })} /></MField>
                  ))}
                </MGrid>
              </MSection>
            )}
          </fieldset>
        )}
      </div>
    </Modal>
  )
}
