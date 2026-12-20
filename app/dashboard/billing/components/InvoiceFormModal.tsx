"use client"

import { useEffect, useMemo, useState } from "react"
import { Plus, X } from "lucide-react"
import { Modal, MBtn, MDateInput, MField, MGrid, MInput, MSegmented, MSelect } from "@/components/ui/Modal"
import { LINE_TYPES, LINE_TYPE_LABELS, type LineType } from "@/lib/billing/run"
import { lineAmount } from "@/lib/billing/money"
import type { InvoiceDetail } from "@/app/api/modules/billing/billing.types"
import { ErrorBanner, api, errText, money, mono, toDecimal, toMinor } from "./billing-ui"

type Line = { description: string; quantity: string; unit: string; line_type: LineType }
const emptyLine = (): Line => ({ description: "", quantity: "1", unit: "", line_type: "extra" })

/** New manual draft, or edit of an existing draft (`draft`). */
export function InvoiceFormModal({ open, draft, onClose, onSaved }: { open: boolean; draft: InvoiceDetail | null; onClose: () => void; onSaved: (id: string) => void }) {
  const [families, setFamilies] = useState<{ id: string; name: string }[]>([])
  const [payer, setPayer] = useState<"Family" | "Subsidy programme">(draft?.payer_type === "subsidy_program" ? "Subsidy programme" : "Family")
  const [familyId, setFamilyId] = useState(draft?.family_id ?? "")
  const [programs, setPrograms] = useState<{ id: string; name: string }[]>([])
  const [programId, setProgramId] = useState(draft?.payer_id ?? "")
  const [periodStart, setPeriodStart] = useState(draft?.period_start ?? "")
  const [periodEnd, setPeriodEnd] = useState(draft?.period_end ?? "")
  const [due, setDue] = useState(draft?.due_date ?? "")
  const [lines, setLines] = useState<Line[]>(draft?.lines.map((l) => ({ description: l.description, quantity: String(Number(l.quantity)), unit: toDecimal(l.unit_price_minor), line_type: l.line_type })) ?? [emptyLine()])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open || draft) return
    let alive = true
    api<{ id: string; name: string }[]>("/api/families").then((f) => { if (alive) setFamilies(f.map((x) => ({ id: x.id, name: x.name }))) }).catch(() => {})
    api<{ id: string; name: string }[]>("/api/subsidy-programs").then((p) => { if (alive) setPrograms(p.map((x) => ({ id: x.id, name: x.name }))) }).catch(() => {})
    return () => { alive = false }
  }, [open, draft])

  const parsed = useMemo(() => lines.map((l) => {
    const q = Number(l.quantity.replace(",", "."))
    const u = toMinor(l.unit)
    return { ...l, q, u, amount: Number.isFinite(q) && u !== null ? lineAmount(q, u) : null }
  }), [lines])
  const total = parsed.reduce((s, l) => s + (l.amount ?? 0), 0)
  const valid = parsed.every((l) => l.description.trim() && l.amount !== null && l.q !== 0) && (draft || (payer === "Subsidy programme" ? programId : familyId))

  async function save() {
    setBusy(true); setError(null)
    try {
      const body = {
        period_start: periodStart || null, period_end: periodEnd || null, due_date: due || null,
        lines: parsed.map((l) => ({ description: l.description.trim(), quantity: l.q, unit_price_minor: l.u, line_type: l.line_type })),
      }
      const saved = draft
        ? await api<{ id: string }>(`/api/billing/invoices/${draft.id}`, "PATCH", body)
        : await api<{ id: string }>("/api/billing/invoices", "POST", { ...body, payer_type: payer === "Family" ? "family" : "subsidy_program", family_id: payer === "Family" ? familyId : null, payer_id: payer === "Family" ? null : programId })
      onSaved(saved.id)
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }

  const set = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)))

  return (
    <Modal open={open} onClose={onClose} width={760} title={draft ? "Edit draft" : "New invoice"} sub="Saved as a draft; it gets its number when you issue it."
      footer={<><MBtn variant="ghost" onClick={onClose}>Cancel</MBtn><MBtn disabled={busy || !valid} onClick={save}>Save draft</MBtn></>}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <ErrorBanner error={error} />
        {!draft && (
          <MGrid>
            <MField label="Payer"><MSegmented options={["Family", "Subsidy programme"]} value={payer} onChange={(v) => setPayer(v as typeof payer)} /></MField>
            {payer === "Subsidy programme" && (
              <MField label="Programme" required hint={programs.length ? undefined : "Add programmes in Billing → Subsidies"}>
                <MSelect value={programId} onChange={(e) => setProgramId(e.target.value)}>
                  <option value="">Choose…</option>
                  {programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </MSelect>
              </MField>
            )}
            {payer === "Family" && (
              <MField label="Family" required>
                <MSelect value={familyId} onChange={(e) => setFamilyId(e.target.value)}>
                  <option value="">Choose…</option>
                  {families.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </MSelect>
              </MField>
            )}
          </MGrid>
        )}
        <MGrid cols={3}>
          <MField label="Period from" optional><MDateInput value={periodStart} onChange={setPeriodStart} /></MField>
          <MField label="Period to" optional><MDateInput value={periodEnd} onChange={setPeriodEnd} /></MField>
          <MField label="Due date" optional hint="Empty = payment terms from the issue date"><MDateInput value={due} onChange={setDue} /></MField>
        </MGrid>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {parsed.map((l, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: "minmax(160px,1fr) 110px 70px 110px 100px 28px", gap: 6, alignItems: "center", overflowX: "auto" }}>
              <MInput placeholder="Description" value={l.description} onChange={(e) => set(i, { description: e.target.value })} />
              <MSelect value={l.line_type} onChange={(e) => set(i, { line_type: e.target.value as LineType })}>
                {LINE_TYPES.map((t) => <option key={t} value={t}>{LINE_TYPE_LABELS[t]}</option>)}
              </MSelect>
              <MInput inputMode="decimal" aria-label="Quantity" value={l.quantity} onChange={(e) => set(i, { quantity: e.target.value })} />
              <MInput inputMode="decimal" aria-label="Unit price" placeholder="0.00" value={l.unit} onChange={(e) => set(i, { unit: e.target.value })} />
              <span style={{ ...mono, textAlign: "right", color: l.amount === null ? "#C0392B" : undefined }}>{l.amount === null ? "—" : money(l.amount)}</span>
              <button type="button" className="kh-btn" aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))}><X size={12} /></button>
            </div>
          ))}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <button type="button" className="kh-btn" onClick={() => setLines([...lines, emptyLine()])}><Plus size={12} /> Line</button>
            <span style={{ fontSize: 13 }}>Subtotal <b style={mono}>{money(total)}</b> <span style={{ color: "var(--kh-ink-400)", fontSize: 11.5 }}>(discounts as negative unit prices; VAT added if enabled)</span></span>
          </div>
        </div>
      </div>
    </Modal>
  )
}
