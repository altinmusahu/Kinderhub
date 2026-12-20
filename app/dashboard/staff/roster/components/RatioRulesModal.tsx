"use client"

import { useState } from "react"
import { Plus, Scale, Trash2 } from "lucide-react"
import { MBtn, MField, MGrid, MInput, MSection, MSelect, MToggle, Modal } from "@/components/ui/Modal"
import { DEFAULT_RATIO_RULES, QUALIFICATION_LABELS, QUALIFICATION_LEVELS, type RatioBand, type RatioRules } from "@/lib/ratio-engine"

/** Each band ends the month before the next one starts; the last is open-ended. */
function normalise(bands: RatioBand[]): RatioBand[] {
  const sorted = [...bands].sort((a, b) => a.min_months - b.min_months)
  return sorted.map((b, i) => ({ ...b, max_months: i < sorted.length - 1 ? Math.max(b.min_months, sorted[i + 1].min_months - 1) : null }))
}

function BandsEditor({ bands, onChange, disabled }: { bands: RatioBand[]; onChange: (b: RatioBand[]) => void; disabled: boolean }) {
  const update = (i: number, patch: Partial<RatioBand>) => onChange(bands.map((b, j) => (j === i ? { ...b, ...patch } : b)))
  return (
    <div className="kh-table-scroll">
      <table className="kh-table" style={{ fontSize: 12, minWidth: 480 }}>
        <thead>
          <tr><th>Age band</th><th>From (months)</th><th>Up to</th><th>Children per staff</th><th>Weight</th><th /></tr>
        </thead>
        <tbody>
          {bands.map((b, i) => (
            <tr key={i}>
              <td><MInput value={b.label} disabled={disabled} onChange={(e) => update(i, { label: e.target.value })} /></td>
              <td style={{ width: 90 }}>
                <MInput type="number" min={0} max={216} value={b.min_months} disabled={disabled || i === 0}
                  onChange={(e) => update(i, { min_months: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
              </td>
              <td style={{ color: "var(--kh-ink-500)", whiteSpace: "nowrap" }}>{b.max_months === null ? "and older" : `${b.max_months} months`}</td>
              <td style={{ width: 90 }}>
                <MInput type="number" min={0.5} max={30} step={0.5} value={b.children_per_staff} disabled={disabled}
                  onChange={(e) => update(i, { children_per_staff: Number(e.target.value) || 0 })} />
              </td>
              <td style={{ width: 80 }}>
                <MInput type="number" min={0.1} max={5} step={0.1} value={b.weight} disabled={disabled}
                  onChange={(e) => update(i, { weight: Number(e.target.value) || 0 })} />
              </td>
              <td style={{ width: 32 }}>
                {!disabled && bands.length > 1 && i > 0 && (
                  <button type="button" aria-label={`Remove ${b.label}`} onClick={() => onChange(bands.filter((_, j) => j !== i))}
                    style={{ background: "none", border: "none", color: "var(--kh-ink-400)", cursor: "pointer" }}><Trash2 size={13} /></button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!disabled && bands.length < 10 && (
        <button type="button" className="kh-btn" style={{ marginTop: 6 }}
          onClick={() => {
            const last = bands[bands.length - 1]
            onChange([...bands, { label: "New band", min_months: (last?.min_months ?? 0) + 12, max_months: null, children_per_staff: last?.children_per_staff ?? 5, weight: 1 }])
          }}>
          <Plus size={12} /> Add age band
        </button>
      )}
    </div>
  )
}

export function RatioRulesModal({ rules, locations, canEdit, onClose, onSaved }: {
  rules: RatioRules
  locations: { id: string; name: string }[]
  canEdit: boolean
  onClose: () => void
  onSaved: (r: RatioRules) => void
}) {
  const [r, setR] = useState<RatioRules>(rules)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ro = !canEdit
  const set = <K extends keyof RatioRules>(k: K, v: RatioRules[K]) => setR((x) => ({ ...x, [k]: v }))
  const free = locations.filter((l) => !r.location_overrides.some((o) => o.location_id === l.id))

  async function save() {
    setSaving(true); setError(null)
    const body: RatioRules = {
      ...r,
      bands: normalise(r.bands),
      location_overrides: r.location_overrides.map((o) => ({ ...o, bands: normalise(o.bands) })),
    }
    const res = await fetch("/api/ratio/rules", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    const out = await res.json().catch(() => null)
    setSaving(false)
    if (!res.ok) { setError(out?.error ?? "Could not save the rules"); return }
    onSaved(body)
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Ratio rules"
      sub="Set these to match your cantonal operating permit. The defaults are only a starting point."
      icon={<Scale size={18} />}
      width={720}
      footerLeft={canEdit ? <MBtn variant="ghost" onClick={() => setR(DEFAULT_RATIO_RULES)}>Reset to defaults</MBtn> : undefined}
      footer={canEdit ? (
        <>
          <MBtn variant="ghost" onClick={onClose}>Cancel</MBtn>
          <MBtn onClick={save} disabled={saving}>{saving ? "Saving…" : "Save rules"}</MBtn>
        </>
      ) : <MBtn variant="ghost" onClick={onClose}>Close</MBtn>}
    >
      {error && <div role="alert" style={{ background: "#FDEAEA", color: "#C0392B", borderRadius: 8, padding: "8px 12px", fontSize: 12.5, marginBottom: 12 }}>{error}</div>}
      {ro && <p style={{ fontSize: 12, color: "var(--kh-ink-500)", marginTop: 0 }}>Read only: changing the rules needs Roster and Settings edit access.</p>}

      <MSection idx="01" title="Age bands" desc="Staff needed for a group = Σ (weight ÷ children per staff) over the children present. Age is counted in full months on the day.">
        <BandsEditor bands={r.bands} disabled={ro} onChange={(b) => set("bands", normalise(b))} />
      </MSection>

      <MSection idx="02" title="Location overrides" desc="A location with a different permit uses its own bands instead.">
        {r.location_overrides.map((o, i) => (
          <div key={o.location_id} style={{ border: "1px solid var(--kh-border)", borderRadius: 8, padding: 10, marginBottom: 8 }}>
            <div style={{ display: "flex", alignItems: "center", marginBottom: 6 }}>
              <strong style={{ fontSize: 12.5 }}>{locations.find((l) => l.id === o.location_id)?.name ?? "Unknown location"}</strong>
              {!ro && (
                <button type="button" className="kh-btn" style={{ marginLeft: "auto" }}
                  onClick={() => set("location_overrides", r.location_overrides.filter((_, j) => j !== i))}>Remove override</button>
              )}
            </div>
            <BandsEditor bands={o.bands} disabled={ro}
              onChange={(b) => set("location_overrides", r.location_overrides.map((x, j) => (j === i ? { ...x, bands: normalise(b) } : x)))} />
          </div>
        ))}
        {!ro && free.length > 0 && (
          <MSelect value="" onChange={(e) => e.target.value && set("location_overrides", [...r.location_overrides, { location_id: e.target.value, bands: r.bands }])}>
            <option value="">Add an override for…</option>
            {free.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </MSelect>
        )}
        {r.location_overrides.length === 0 && ro && <p style={{ fontSize: 12, color: "var(--kh-ink-400)" }}>None.</p>}
      </MSection>

      <MSection idx="03" title="Who counts" desc="How much each qualification counts as on the floor. Staff marked “not in ratio” in their work history count 0.">
        <MGrid cols={3}>
          {QUALIFICATION_LEVELS.map((q) => (
            <MField key={q} label={QUALIFICATION_LABELS[q]}>
              <MInput type="number" min={0} max={2} step={0.25} value={r.staff_factors[q]} disabled={ro}
                onChange={(e) => set("staff_factors", { ...r.staff_factors, [q]: Number(e.target.value) || 0 })} />
            </MField>
          ))}
        </MGrid>
        <div style={{ marginTop: 10 }}>
          <MToggle on={r.require_qualified} title="Require a qualified person"
            desc="A half hour with children but no qualified staff member on the floor is a breach."
            onChange={ro ? undefined : (v) => set("require_qualified", v)} />
        </div>
      </MSection>

      <MSection idx="04" title="Times and thresholds">
        <MGrid cols={3}>
          <MField label="Tight at" hint="Share of staff capacity in use">
            <MInput type="number" min={50} max={100} step={5} suf="%" value={Math.round(r.tight_threshold * 100)} disabled={ro}
              onChange={(e) => set("tight_threshold", Math.min(1, Math.max(0.5, (Number(e.target.value) || 90) / 100)))} />
          </MField>
          <MField label="Morning half day until">
            <MInput type="time" value={r.half_day.am_until} disabled={ro} onChange={(e) => set("half_day", { ...r.half_day, am_until: e.target.value })} />
          </MField>
          <MField label="Afternoon half day from">
            <MInput type="time" value={r.half_day.pm_from} disabled={ro} onChange={(e) => set("half_day", { ...r.half_day, pm_from: e.target.value })} />
          </MField>
          <MField label="Default opening" hint="When a class has no schedule">
            <MInput type="time" value={r.default_hours.opens} disabled={ro} onChange={(e) => set("default_hours", { ...r.default_hours, opens: e.target.value })} />
          </MField>
          <MField label="Default closing">
            <MInput type="time" value={r.default_hours.closes} disabled={ro} onChange={(e) => set("default_hours", { ...r.default_hours, closes: e.target.value })} />
          </MField>
        </MGrid>
      </MSection>
    </Modal>
  )
}
