"use client"

import { useState } from "react"
import { Modal, MBtn, MField } from "@/components/ui/Modal"
import type { BankImportResult } from "@/app/api/modules/billing/billing.types"
import { ErrorBanner, errText } from "./billing-ui"

export function BankImportModal({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: (r: BankImportResult) => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [result, setResult] = useState<BankImportResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function close() { setFile(null); setResult(null); setError(null); onClose() }

  async function upload() {
    if (!file) return
    setBusy(true); setError(null)
    try {
      const form = new FormData()
      form.append("file", file)
      const res = await fetch("/api/billing/bank-import", { method: "POST", body: form })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "Import failed")
      setResult(body)
      onImported(body)
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }

  return (
    <Modal open={open} onClose={close} title="Import bank file" sub="camt.054 (QR / ESR credit notifications) or camt.053 (account statement), XML"
      footer={result ? <MBtn onClick={close}>Done</MBtn> : <><MBtn variant="ghost" onClick={close}>Cancel</MBtn><MBtn disabled={!file || busy} onClick={upload}>{busy ? "Importing…" : "Import"}</MBtn></>}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <ErrorBanner error={error} />
        {!result && (
          <MField label="File" hint="Payments are matched by QR / SCOR reference. Uploading the same file again doesn't book anything twice.">
            <input type="file" accept=".xml,application/xml,text/xml" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </MField>
        )}
        {result && (
          <div className="kh-field-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10 }}>
            {([
              ["File", result.kind], ["Credits", result.credits], ["Matched", result.matched], ["To match by hand", result.unmatched],
              ["Already imported", result.duplicates], ["Other currency", result.unknown_currency],
              ["Ignored (debits, reversals, pending)", result.skipped.debits + result.skipped.reversals + result.skipped.not_booked],
            ] as const).map(([k, v]) => (
              <div key={k} className="kh-card" style={{ padding: "10px 12px" }}>
                <div style={{ fontSize: 11, color: "var(--kh-ink-400)" }}>{k}</div>
                <div style={{ fontFamily: "var(--kh-font-serif)", fontSize: 22 }}>{v}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}
