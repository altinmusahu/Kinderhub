"use client"

import { useState } from "react"
import { Modal, MBtn, MDateInput, MField, MGrid, MInput, MSelect } from "@/components/ui/Modal"
import { localToday } from "@/lib/zurich-time"
import { TARIFF_UNITS, TARIFF_UNIT_LABELS, type TariffUnit } from "@/lib/billing/run"
import type { Tariff } from "@/app/api/modules/billing/billing.types"
import { ErrorBanner, api, errText, toDecimal, toMinor } from "./billing-ui"

export function TariffModal({ tariff, onClose, onSaved }: { tariff: Tariff | "new"; onClose: () => void; onSaved: () => void }) {
  const t = tariff === "new" ? null : tariff
  const [name, setName] = useState(t?.name ?? "")
  const [unit, setUnit] = useState<TariffUnit>(t?.unit ?? "day")
  const [price, setPrice] = useState(t ? toDecimal(t.price_minor) : "")
  const [from, setFrom] = useState(t?.valid_from ?? localToday())
  const [until, setUntil] = useState(t?.valid_until ?? "")
  const [minAge, setMinAge] = useState(t?.age_band ? String(t.age_band.min_months) : "")
  const [maxAge, setMaxAge] = useState(t?.age_band?.max_months != null ? String(t.age_band.max_months) : "")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const priceMinor = toMinor(price)

  async function save() {
    setBusy(true); setError(null)
    try {
      const body = {
        name, unit, price_minor: priceMinor, valid_from: from, valid_until: until || null, location_id: t?.location_id ?? null,
        age_band: minAge || maxAge ? { min_months: Number(minAge || 0), max_months: maxAge ? Number(maxAge) : null } : null,
        income_bands: t?.income_bands ?? null,
      }
      await api(t ? `/api/billing/tariffs/${t.id}` : "/api/billing/tariffs", t ? "PUT" : "POST", body)
      onSaved()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }

  async function remove() {
    if (!t || !confirm(`Delete the tariff "${t.name}"?`)) return
    setBusy(true)
    try { await api(`/api/billing/tariffs/${t.id}`, "DELETE"); onSaved() } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} title={t ? "Edit tariff" : "New tariff"} sub="A family's plan label picks the tariff with the same name"
      footer={<>{t && <MBtn variant="danger" disabled={busy} onClick={remove}>Delete</MBtn>}<MBtn variant="ghost" onClick={onClose}>Cancel</MBtn><MBtn disabled={busy || !name.trim() || priceMinor === null || priceMinor < 0 || !from} onClick={save}>Save</MBtn></>}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <ErrorBanner error={error} />
        <MGrid>
          <MField label="Name" required><MInput value={name} onChange={(e) => setName(e.target.value)} /></MField>
          <MField label="Price" required><MInput pre="CHF" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></MField>
          <MField label="Unit" colSpan={2}>
            <MSelect value={unit} onChange={(e) => setUnit(e.target.value as TariffUnit)}>
              {TARIFF_UNITS.map((u) => <option key={u} value={u}>{TARIFF_UNIT_LABELS[u]}</option>)}
            </MSelect>
          </MField>
          <MField label="Valid from" required><MDateInput value={from} onChange={setFrom} /></MField>
          <MField label="Valid until" optional><MDateInput value={until} onChange={setUntil} /></MField>
          <MField label="Age from (months)" optional><MInput inputMode="numeric" value={minAge} onChange={(e) => setMinAge(e.target.value.replace(/\D/g, ""))} /></MField>
          <MField label="Age to (months)" optional><MInput inputMode="numeric" value={maxAge} onChange={(e) => setMaxAge(e.target.value.replace(/\D/g, ""))} /></MField>
        </MGrid>
        {t?.income_bands?.length ? <div style={{ fontSize: 12, color: "var(--kh-ink-400)" }}>{t.income_bands.length} income bands stored (not applied yet: no household income on families).</div> : null}
      </div>
    </Modal>
  )
}
