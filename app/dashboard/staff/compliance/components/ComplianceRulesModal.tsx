"use client"

import { useEffect, useState } from "react"
import { ListChecks } from "lucide-react"
import { MBtn, MField, MGrid, MInput, MSection, Modal } from "@/components/ui/Modal"
import { DEFAULT_COMPLIANCE_RULES, STAFF_CHECK_LABELS, STAFF_CHECK_TYPES, type ComplianceRules, type StaffCheckType } from "@/lib/staff-compliance"

type Role = { id: string; name: string }
const ALL = "__all__"

export function ComplianceRulesModal({ canEdit, onClose, onSaved }: { canEdit: boolean; onClose: () => void; onSaved: () => void }) {
  const [rules, setRules] = useState<ComplianceRules | null>(null)
  const [roles, setRoles] = useState<Role[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ro = !canEdit

  useEffect(() => {
    let alive = true
    fetch("/api/staff-compliance/rules")
      .then(async (res) => {
        const body = await res.json().catch(() => null)
        if (!alive) return
        if (!res.ok) { setError(body?.error ?? "Could not load the rules"); return }
        setRules(body.rules)
        setRoles(body.roles)
      })
      .catch(() => { if (alive) setError("Could not load the rules") })
    return () => { alive = false }
  }, [])

  function required(col: string, type: StaffCheckType): boolean {
    if (!rules) return false
    if (col === ALL) return rules.required_for_all.includes(type)
    return rules.required_by_role.find((r) => r.role_id === col)?.types.includes(type) ?? false
  }

  function toggle(col: string, type: StaffCheckType) {
    if (!rules || ro) return
    const flip = (list: StaffCheckType[]) => (list.includes(type) ? list.filter((t) => t !== type) : [...list, type])
    if (col === ALL) { setRules({ ...rules, required_for_all: flip(rules.required_for_all) }); return }
    const existing = rules.required_by_role.find((r) => r.role_id === col)
    const next = existing
      ? rules.required_by_role.map((r) => (r.role_id === col ? { ...r, types: flip(r.types) } : r))
      : [...rules.required_by_role, { role_id: col, types: [type] }]
    setRules({ ...rules, required_by_role: next.filter((r) => r.types.length > 0) })
  }

  async function save() {
    if (!rules) return
    setSaving(true); setError(null)
    const res = await fetch("/api/staff-compliance/rules", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(rules) })
    const out = await res.json().catch(() => null)
    setSaving(false)
    if (!res.ok) { setError(out?.error ?? "Could not save the rules"); return }
    onSaved()
  }

  const cols = [{ id: ALL, name: "Everyone" }, ...roles]

  return (
    <Modal
      open
      onClose={onClose}
      title="Required checks"
      sub="Which checks each role needs and how often they are renewed. Set these to your canton's and your own requirements."
      icon={<ListChecks size={18} />}
      width={760}
      footerLeft={canEdit && rules ? <MBtn variant="ghost" onClick={() => setRules(DEFAULT_COMPLIANCE_RULES)}>Reset to defaults</MBtn> : undefined}
      footer={canEdit ? (
        <>
          <MBtn variant="ghost" onClick={onClose}>Cancel</MBtn>
          <MBtn onClick={save} disabled={saving || !rules}>{saving ? "Saving…" : "Save"}</MBtn>
        </>
      ) : <MBtn variant="ghost" onClick={onClose}>Close</MBtn>}
    >
      {error && <div role="alert" style={{ background: "#FDEAEA", color: "#C0392B", borderRadius: 8, padding: "8px 12px", fontSize: 12.5, marginBottom: 12 }}>{error}</div>}
      {ro && <p style={{ fontSize: 12, color: "var(--kh-ink-500)", marginTop: 0 }}>Read only: changing these needs Staff checks and Settings edit access.</p>}
      {!rules ? (
        <p style={{ fontSize: 13, color: "var(--kh-ink-400)" }}>Loading…</p>
      ) : (
        <>
          <MSection idx="01" title="Mandatory per role" desc="“Everyone” applies to all active staff; a role adds its own checks on top.">
            <div className="kh-table-scroll">
              <table className="kh-table" style={{ fontSize: 12, minWidth: 420 + roles.length * 70 }}>
                <thead>
                  <tr><th>Check</th>{cols.map((c) => <th key={c.id} style={{ textAlign: "center" }}>{c.name}</th>)}</tr>
                </thead>
                <tbody>
                  {STAFF_CHECK_TYPES.map((t) => (
                    <tr key={t}>
                      <td>{STAFF_CHECK_LABELS[t]}</td>
                      {cols.map((c) => (
                        <td key={c.id} style={{ textAlign: "center" }}>
                          <input
                            type="checkbox"
                            className="kh-checkbox"
                            aria-label={`${STAFF_CHECK_LABELS[t]} required for ${c.name}`}
                            checked={required(c.id, t) || (c.id !== ALL && required(ALL, t))}
                            disabled={ro || (c.id !== ALL && required(ALL, t))}
                            onChange={() => toggle(c.id, t)}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </MSection>

          <MSection idx="02" title="Renewal" desc="Months until a check is due again, from its issue date. Empty = no renewal (an expiry date can still be entered, e.g. a work permit).">
            <MGrid cols={3}>
              {STAFF_CHECK_TYPES.map((t) => (
                <MField key={t} label={STAFF_CHECK_LABELS[t]}>
                  <MInput
                    type="number" min={1} max={240} suf="months" disabled={ro}
                    value={rules.renewal_months[t] ?? ""}
                    onChange={(e) => setRules({ ...rules, renewal_months: { ...rules.renewal_months, [t]: e.target.value ? Math.max(1, Math.round(Number(e.target.value))) : null } })}
                  />
                </MField>
              ))}
            </MGrid>
          </MSection>

          <MSection idx="03" title="Windows">
            <MGrid>
              <MField label="“Expiring” from" hint="Days before the due date">
                <MInput type="number" min={7} max={365} suf="days" disabled={ro} value={rules.expiring_within_days}
                  onChange={(e) => setRules({ ...rules, expiring_within_days: Math.round(Number(e.target.value)) || 60 })} />
              </MField>
              <MField label="New-hire report covers" hint="Days since the first start date">
                <MInput type="number" min={7} max={730} suf="days" disabled={ro} value={rules.new_hire_days}
                  onChange={(e) => setRules({ ...rules, new_hire_days: Math.round(Number(e.target.value)) || 90 })} />
              </MField>
            </MGrid>
          </MSection>
        </>
      )}
    </Modal>
  )
}
