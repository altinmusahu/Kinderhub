"use client"

import { useState } from "react"
import { AlertTriangle } from "lucide-react"
import { Modal, MBtn, MField, MInput } from "@/components/ui/Modal"
import type { RunPreview } from "@/app/api/modules/billing/billing.types"
import { ErrorBanner, Notice, api, errText, money, mono } from "./billing-ui"

type Step = "month" | "preview" | "issue"

function nextMonth(): string {
  const d = new Date()
  const m = d.getMonth() + 2 // the month ahead (invoices are sent in advance)
  return m > 12 ? `${d.getFullYear() + 1}-01` : `${d.getFullYear()}-${String(m).padStart(2, "0")}`
}

/** Monthly run: month → preview (nothing saved) → create drafts → issue them in batches of 25. */
export function RunModal({ open, onClose, onChanged }: { open: boolean; onClose: () => void; onChanged: () => void }) {
  const [step, setStep] = useState<Step>("month")
  const [month, setMonth] = useState(nextMonth())
  const [preview, setPreview] = useState<RunPreview | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [created, setCreated] = useState<string[]>([])
  const [skipped, setSkipped] = useState<{ family_id: string; reason: string }[]>([])
  const [programInvoices, setProgramInvoices] = useState(0)
  const [progress, setProgress] = useState<{ done: number; failed: { id: string; error: string }[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function reset() {
    setStep("month"); setPreview(null); setCreated([]); setSkipped([]); setProgress(null); setError(null)
    onClose()
  }

  async function loadPreview() {
    setBusy(true); setError(null)
    try {
      const p = await api<RunPreview>("/api/billing/run/preview", "POST", { month })
      setPreview(p)
      setSelected(new Set(p.families.filter((f) => f.billable && !f.already_invoiced).map((f) => f.family_id)))
      setStep("preview")
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }

  async function confirmRun() {
    setBusy(true); setError(null)
    try {
      const out = await api<{ created: string[]; skipped: { family_id: string; reason: string }[]; program_invoices: string[] }>("/api/billing/run/confirm", "POST", { month, family_ids: [...selected] })
      setCreated(out.created); setSkipped(out.skipped); setProgramInvoices(out.program_invoices.length); setStep("issue")
      onChanged()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }

  async function issueAll() {
    setBusy(true); setError(null)
    const failed: { id: string; error: string }[] = []
    let done = 0
    try {
      for (let i = 0; i < created.length; i += 25) {
        const out = await api<{ issued: unknown[]; failed: { id: string; error: string }[] }>("/api/billing/run/issue", "POST", { ids: created.slice(i, i + 25) })
        done += out.issued.length
        failed.push(...out.failed)
        setProgress({ done, failed: [...failed] })
        if (out.failed.length && out.issued.length === 0) break
      }
    } catch (e) { setError(errText(e)) } finally { setBusy(false); onChanged() }
  }

  const name = (id: string) => preview?.families.find((f) => f.family_id === id)?.family_name ?? id
  const selectedTotal = preview?.families.filter((f) => selected.has(f.family_id)).reduce((s, f) => s + f.total_minor, 0) ?? 0

  const footer = step === "month"
    ? <><MBtn variant="ghost" onClick={reset}>Cancel</MBtn><MBtn disabled={busy || !/^\d{4}-\d{2}$/.test(month)} onClick={loadPreview}>{busy ? "Computing…" : "Preview"}</MBtn></>
    : step === "preview"
      ? <><MBtn variant="ghost" onClick={() => setStep("month")}>Back</MBtn><MBtn disabled={busy || selected.size === 0} onClick={confirmRun}>Create {selected.size} drafts</MBtn></>
      : <><MBtn variant="ghost" onClick={reset}>{progress ? "Close" : "Later (keep drafts)"}</MBtn>{!progress && created.length > 0 && <MBtn disabled={busy} onClick={issueAll}>{busy ? "Issuing…" : `Issue ${created.length} invoices`}</MBtn>}</>

  return (
    <Modal open={open} onClose={reset} width={820} title="Monthly invoice run" sub="Computed from the children's bookings, contracts and tariffs" footer={footer}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <ErrorBanner error={error} />
        {step === "month" && (
          <MField label="Month to invoice" hint="Usually the coming month. Absence credits apply to the month before.">
            <MInput type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          </MField>
        )}

        {step === "preview" && preview && (
          <>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 16, fontSize: 13 }}>
              <span><b>{preview.label}</b></span>
              <span>{preview.totals.families} families with bookings</span>
              <span>Selected total <b style={mono}>{money(selectedTotal, preview.currency)}</b></span>
              {preview.totals.warnings > 0 && <span style={{ color: "#B07A1A" }}><AlertTriangle size={12} /> {preview.totals.warnings} warnings</span>}
            </div>
            {preview.programs.length > 0 && (
              <div style={{ fontSize: 12.5, color: "var(--kh-ink-600)" }}>
                Subsidy programmes: {preview.programs.map((p) => `${p.program_name} ${money(p.total_minor, preview.currency)} (${p.children} ${p.children === 1 ? "child" : "children"})`).join(" · ")}
              </div>
            )}
            <div className="kh-table-scroll" style={{ maxHeight: "52vh", overflowY: "auto" }}>
              <table className="kh-table" style={{ width: "100%" }}>
                <thead><tr><th /><th>Family</th><th>Lines</th><th style={{ textAlign: "right" }}>Total</th></tr></thead>
                <tbody>
                  {preview.families.map((f) => {
                    const disabled = !f.billable || !!f.already_invoiced
                    return (
                      <tr key={f.family_id} style={{ opacity: disabled ? 0.55 : 1, verticalAlign: "top" }}>
                        <td><input type="checkbox" aria-label={`Invoice ${f.family_name}`} disabled={disabled} checked={selected.has(f.family_id)}
                          onChange={(e) => { const s = new Set(selected); if (e.target.checked) s.add(f.family_id); else s.delete(f.family_id); setSelected(s) }} /></td>
                        <td style={{ fontSize: 13, fontWeight: 500 }}>
                          {f.family_name}
                          {f.already_invoiced && <div style={{ fontSize: 11.5, color: "var(--kh-ink-400)" }}>Already invoiced ({f.already_invoiced})</div>}
                          {f.warnings.map((w, i) => <div key={i} style={{ fontSize: 11.5, color: "#B07A1A", fontWeight: 400 }}>⚠ {w}</div>)}
                        </td>
                        <td style={{ fontSize: 12 }}>
                          {f.lines.map((l, i) => (
                            <div key={i} style={{ display: "flex", gap: 8, justifyContent: "space-between" }}>
                              <span>{l.description}</span><span style={mono}>{money(l.amount_minor, preview.currency)}</span>
                            </div>
                          ))}
                          {f.vat_minor !== 0 && <div style={{ display: "flex", justifyContent: "space-between" }}><span>VAT</span><span style={mono}>{money(f.vat_minor, preview.currency)}</span></div>}
                          {f.subsidies.map((k) => (
                            <div key={k.kid_id} style={{ marginTop: 4, fontSize: 11.5, color: "var(--kh-ink-500)" }}>
                              {k.kid_name}: care {money(k.care_total_minor, preview.currency)} = parents {money(k.parent_share_minor, preview.currency)} + subsidy {money(k.care_total_minor - k.parent_share_minor, preview.currency)}
                            </div>
                          ))}
                        </td>
                        <td style={{ ...mono, textAlign: "right", fontWeight: 600 }}>{money(f.total_minor, preview.currency)}</td>
                      </tr>
                    )
                  })}
                  {preview.families.length === 0 && <tr><td colSpan={4} style={{ fontSize: 13, color: "var(--kh-ink-400)" }}>No active bookings in this month.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}

        {step === "issue" && (
          <>
            <div style={{ fontSize: 13 }}>{created.length} drafts created. Issuing gives each its number and QR-bill PDF; drafts can still be edited or deleted before that.</div>
            {programInvoices > 0 && (
              <Notice>{programInvoices} subsidy programme {programInvoices === 1 ? "invoice is" : "invoices are"} ready as drafts. Issue {programInvoices === 1 ? "it" : "them"} from the invoice list once every family of the month is invoiced.</Notice>
            )}
            {skipped.length > 0 && (
              <Notice>
                {skipped.length} skipped:{" "}
                {skipped.slice(0, 8).map((s) => `${name(s.family_id)} (${s.reason})`).join(", ")}{skipped.length > 8 ? "…" : ""}
              </Notice>
            )}
            {progress && (
              <div style={{ fontSize: 13 }}>
                Issued <b>{progress.done}</b> of {created.length}.
                {progress.failed.length > 0 && <ErrorBanner error={`${progress.failed.length} not issued: ${progress.failed[0].error}`} />}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
