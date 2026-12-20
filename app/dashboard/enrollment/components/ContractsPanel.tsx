"use client"

import { useCallback, useEffect, useState } from "react"
import { Check, Copy, FileSignature, Send, XCircle } from "lucide-react"
import { MBtn, MDateInput, MField, MGrid, MInput, MSection, MSelect, MToggle } from "@/components/ui/Modal"
import { DaysEditor } from "@/app/components/dashboard/enrollment/DaysEditor"
import { ContractStatusPill } from "@/app/components/dashboard/enrollment/badges"
import type { ContractView, SendResult } from "@/app/api/modules/contracts/contracts.types"
import type { PipelineEntry } from "@/app/api/modules/waitlist/waitlist.types"
import { carePercentage, fullDaysFor, type BookingDays } from "@/lib/bookings"
import { formatDate } from "@/components/ui/helper"
import { errorOf, type EnrollmentContext } from "./types"

const today = () => new Date().toISOString().slice(0, 10)

/** "1'850.50" / "1850,50" → 185050 Rappen; null if not a number. */
function toMinor(text: string): number | null {
  const clean = text.replace(/['’\s]/g, "").replace(",", ".")
  if (!clean) return null
  const n = Number(clean)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null
}

export function ContractsPanel({ entry, ctx, onChanged }: { entry: PipelineEntry; ctx: EnrollmentContext; onChanged: () => void }) {
  const [contracts, setContracts] = useState<ContractView[] | null>(null)
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState<(SendResult & { contractId: string }) | null>(null)

  // Bumped to reload the list after an action.
  const [version, setVersion] = useState(0)
  const load = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    let alive = true
    fetch(`/api/enrollment/${entry.id}/contracts`)
      .then((res) => (res.ok ? res.json() : []))
      .catch(() => [])
      .then((rows: ContractView[]) => { if (alive) setContracts(rows) })
    return () => { alive = false }
  }, [entry.id, version])

  async function send(id: string) {
    setBusy(id); setError(null)
    const res = await fetch(`/api/contracts/${id}/send`, { method: "POST" })
    setBusy(null)
    if (!res.ok) { setError(await errorOf(res, "Could not send")); return }
    const body: SendResult = await res.json()
    setSent({ ...body, contractId: id })
    load(); onChanged()
  }

  async function openText(id: string) {
    // Open the tab synchronously (popup blockers), then point it at the signed URL.
    const tab = window.open("", "_blank")
    const res = await fetch(`/api/contracts/${id}/pdf`)
    const body = res.ok ? await res.json().catch(() => null) : null
    if (body?.url && tab) tab.location.href = body.url
    else { tab?.close(); setError("Could not open the contract") }
  }

  async function voidContract(id: string) {
    if (!window.confirm("Void this contract? Open signing links stop working and the planned booking is removed.")) return
    setBusy(id); setError(null)
    const res = await fetch(`/api/contracts/${id}/void`, { method: "POST" })
    setBusy(null)
    if (!res.ok) { setError(await errorOf(res, "Could not void")); return }
    load()
  }

  return (
    <MSection title="Contracts" desc="Simple electronic signature by each guardian">
      {contracts === null ? (
        <p style={{ fontSize: 12.5, color: "var(--kh-ink-400)" }}>Loading…</p>
      ) : contracts.length === 0 ? (
        <p style={{ fontSize: 12.5, color: "var(--kh-ink-400)" }}>No contract yet.</p>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>
          {contracts.map((c) => (
            <div key={c.id} className="kh-card" style={{ padding: 12 }}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                <span style={{ fontFamily: "var(--kh-font-mono)", fontSize: 12, fontWeight: 600 }}>{c.contract_number}</span>
                <ContractStatusPill status={c.status} />
                <span style={{ fontSize: 12, color: "var(--kh-ink-500)" }}>
                  from {formatDate(c.valid_from)}{c.valid_until ? ` to ${formatDate(c.valid_until)}` : ""}
                  {c.monthly_fee_label ? ` · ${c.monthly_fee_label} / month` : ""}
                </span>
                <span style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
                  <button type="button" className="kh-btn" onClick={() => openText(c.id)}>View</button>
                  {ctx.canEdit && ["draft", "sent", "partially_signed"].includes(c.status) && (
                    <>
                      <button type="button" className="kh-btn kh-btn--primary" disabled={busy === c.id} onClick={() => send(c.id)}>
                        <Send size={12} /> {c.status === "draft" ? "Send for signing" : "Resend links"}
                      </button>
                      <button type="button" className="kh-btn" disabled={busy === c.id} onClick={() => voidContract(c.id)}>
                        <XCircle size={12} /> Void
                      </button>
                    </>
                  )}
                </span>
              </div>
              {c.signers.length > 0 && (
                <ul style={{ listStyle: "none", padding: 0, margin: "8px 0 0", display: "grid", gap: 3 }}>
                  {c.signers.map((s) => (
                    <li key={s.parent_id} style={{ fontSize: 12, color: s.signed_at ? "var(--kh-sage-d)" : "var(--kh-ink-500)", display: "flex", gap: 6, alignItems: "center" }}>
                      {s.signed_at ? <Check size={12} /> : <span style={{ width: 12 }}>·</span>}
                      {s.name}
                      {s.signed_at ? ` — signed ${formatDate(s.signed_at)} as “${s.signed_name}”` : " — not signed yet"}
                    </li>
                  ))}
                </ul>
              )}
              {sent?.contractId === c.id && <SentLinks result={sent} />}
            </div>
          ))}
        </div>
      )}

      {error && <p role="alert" style={{ color: "#C0392B", fontSize: 12.5, marginTop: 8 }}>{error}</p>}

      {ctx.canEdit && !creating && (
        <div style={{ marginTop: 10 }}>
          <MBtn variant="secondary" onClick={() => setCreating(true)}><FileSignature size={13} /> New contract</MBtn>
        </div>
      )}
      {ctx.canEdit && creating && (
        <NewContractForm
          entry={entry}
          ctx={ctx}
          onCancel={() => setCreating(false)}
          onCreated={async () => { setCreating(false); load(); onChanged() }}
        />
      )}
      <p style={{ fontSize: 11, color: "var(--kh-ink-400)", marginTop: 10 }}>
        Guardians sign through a personal link with their typed name (simple electronic signature). This is not a
        qualified electronic signature under ZertES. When every guardian has signed, the booking becomes active and
        the child is enrolled.
      </p>
    </MSection>
  )
}

function SentLinks({ result }: { result: SendResult }) {
  const [copied, setCopied] = useState<string | null>(null)
  return (
    <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: "var(--kh-bg)", display: "grid", gap: 6 }}>
      {result.capacity_warning && <p style={{ fontSize: 12, color: "#B07A1A", margin: 0 }}>{result.capacity_warning}</p>}
      {result.links.map((l) => (
        <div key={l.parent_id} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, fontSize: 12 }}>
          <span style={{ fontWeight: 600 }}>{l.name}</span>
          <span style={{ color: "var(--kh-ink-500)" }}>{l.emailed ? "emailed" : "not emailed: share the link"} · valid until {formatDate(l.expires_at)}</span>
          <button
            type="button"
            className="kh-btn"
            style={{ marginLeft: "auto" }}
            onClick={async () => { await navigator.clipboard.writeText(l.url).catch(() => {}); setCopied(l.parent_id) }}
          >
            <Copy size={12} /> {copied === l.parent_id ? "Copied" : "Copy link"}
          </button>
        </div>
      ))}
    </div>
  )
}

function NewContractForm({ entry, ctx, onCancel, onCreated }: {
  entry: PipelineEntry; ctx: EnrollmentContext; onCancel: () => void; onCreated: () => void
}) {
  const defaultTemplate = ctx.templates.find((t) => t.is_default) ?? ctx.templates[0]
  const [classId, setClassId] = useState(entry.class_id ?? ctx.classes[0]?.id ?? "")
  const cls = ctx.classes.find((c) => c.id === classId)
  const [form, setForm] = useState({
    template_id: defaultTemplate?.id ?? "",
    valid_from: entry.desired_start_date && entry.desired_start_date > today() ? entry.desired_start_date : today(),
    valid_until: "",
    days: (entry.desired_days ?? fullDaysFor(null)) as BookingDays,
    fee: "",
    currency_id: ctx.currencies.find((c) => c.currency === "CHF")?.id ?? ctx.currencies[0]?.id ?? "",
  })
  const [override, setOverride] = useState<{ needed: boolean; on: boolean; reason: string }>({ needed: false, on: false, reason: "" })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    const minor = toMinor(form.fee)
    if (form.fee && minor === null) { setError("Enter the monthly fee as a number, e.g. 1850.00"); return }
    setSaving(true); setError(null)
    const res = await fetch(`/api/enrollment/${entry.id}/contract`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        template_id: form.template_id, class_id: classId, valid_from: form.valid_from,
        valid_until: form.valid_until || null, days: form.days,
        monthly_fee_minor: minor, currency_id: minor !== null ? form.currency_id || null : null,
        override_age_range: override.on, override_reason: override.on ? override.reason : undefined,
      }),
    })
    setSaving(false)
    if (res.ok) { onCreated(); return }
    const body = await res.json().catch(() => null)
    if (body?.code === "AGE_OUT_OF_RANGE") setOverride((o) => ({ ...o, needed: true }))
    setError(body?.error ?? "Could not create the contract")
  }

  if (ctx.templates.length === 0) {
    return <p style={{ fontSize: 12.5, color: "var(--kh-ink-500)", marginTop: 10 }}>Create an active contract template in Settings first.</p>
  }

  return (
    <div className="kh-card" style={{ padding: 14, marginTop: 10, display: "grid", gap: 12 }}>
      <MGrid>
        <MField label="Template" required>
          <MSelect value={form.template_id} onChange={(e) => setForm((f) => ({ ...f, template_id: e.target.value }))}>
            {ctx.templates.map((t) => <option key={t.id} value={t.id}>{t.name}{t.language ? ` (${t.language.toUpperCase()})` : ""}</option>)}
          </MSelect>
        </MField>
        <MField label="Class" required>
          <MSelect value={classId} onChange={(e) => setClassId(e.target.value)}>
            {ctx.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </MSelect>
        </MField>
        <MField label="Start" required>
          <MDateInput value={form.valid_from} onChange={(v) => setForm((f) => ({ ...f, valid_from: v }))} />
        </MField>
        <MField label="End" optional hint="Empty = open-ended">
          <MDateInput value={form.valid_until} onChange={(v) => setForm((f) => ({ ...f, valid_until: v }))} />
        </MField>
        <MField label="Monthly fee" optional>
          <MInput inputMode="decimal" placeholder="1850.00" value={form.fee} onChange={(e) => setForm((f) => ({ ...f, fee: e.target.value }))} />
        </MField>
        <MField label="Currency">
          <MSelect value={form.currency_id} onChange={(e) => setForm((f) => ({ ...f, currency_id: e.target.value }))}>
            {ctx.currencies.length === 0 && <option value="">CHF</option>}
            {ctx.currencies.map((c) => <option key={c.id} value={c.id}>{c.currency}</option>)}
          </MSelect>
        </MField>
        <MField label={`Booked days · ${carePercentage(form.days, ctx.units)}% care`} colSpan={2}>
          <DaysEditor value={form.days} weekdays={cls?.weekdays} onChange={(d) => setForm((f) => ({ ...f, days: d }))} />
        </MField>
      </MGrid>
      {override.needed && (
        <div style={{ display: "grid", gap: 8 }}>
          <MToggle on={override.on} title="Override the class age range" desc="Recorded with your reason" onChange={(v) => setOverride((o) => ({ ...o, on: v }))} />
          {override.on && (
            <MField label="Reason" required>
              <MInput value={override.reason} onChange={(e) => setOverride((o) => ({ ...o, reason: e.target.value }))} placeholder="Why this child fits this class" />
            </MField>
          )}
        </div>
      )}
      <p style={{ fontSize: 11, color: "var(--kh-ink-400)", margin: 0 }}>
        The days are reserved as a planned booking; they count against capacity only once every guardian has signed.
      </p>
      {error && <p role="alert" style={{ color: "#C0392B", fontSize: 12.5, margin: 0 }}>{error}</p>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <MBtn variant="ghost" onClick={onCancel}>Cancel</MBtn>
        <MBtn onClick={submit} disabled={saving || !form.template_id || !classId}>{saving ? "Creating…" : "Create draft"}</MBtn>
      </div>
    </div>
  )
}
