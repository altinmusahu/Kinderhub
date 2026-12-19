"use client"

import { useState } from "react"
import { Modal, MBtn, MDateInput, MField, MGrid, MInput, MSelect, MToggle } from "@/components/ui/Modal"

export type FieldSpec =
  | { name: string; label: string; kind: "text" | "textarea" | "number"; required?: boolean; hint?: string; placeholder?: string; span?: 2; max?: number }
  | { name: string; label: string; kind: "select"; options: readonly (readonly [string, string])[]; required?: boolean; hint?: string; span?: 2 }
  | { name: string; label: string; kind: "date"; required?: boolean; hint?: string; span?: 2 }
  | { name: string; label: string; kind: "toggle"; desc?: string; span?: 2 }

export type FormValues = Record<string, string | boolean>

/** Turns form values into a request body: "" → null for optional fields, numbers parsed. */
export function toPayload(fields: FieldSpec[], values: FormValues, onlyChanged?: FormValues): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const f of fields) {
    const v = values[f.name]
    if (onlyChanged && onlyChanged[f.name] === v) continue
    if (f.kind === "toggle") out[f.name] = !!v
    else if (f.kind === "number") out[f.name] = v === "" ? undefined : Number(v)
    else out[f.name] = typeof v === "string" && v.trim() === "" ? null : v
  }
  return out
}

export function RecordFormModal({
  title, sub, fields, initial, submitLabel = "Save", onSubmit, onClose,
}: {
  title: string
  sub?: string
  fields: FieldSpec[]
  initial: FormValues
  submitLabel?: string
  /** Resolves to an error message, or null on success. */
  onSubmit: (values: FormValues) => Promise<string | null>
  onClose: () => void
}) {
  const [values, setValues] = useState<FormValues>(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (name: string, v: string | boolean) => setValues((prev) => ({ ...prev, [name]: v }))

  async function submit(e?: React.FormEvent) {
    e?.preventDefault()
    const missing = fields.find((f) => f.kind !== "toggle" && f.required && !String(values[f.name] ?? "").trim())
    if (missing) { setError(`${missing.label} is required`); return }
    setSaving(true)
    setError(null)
    const err = await onSubmit(values)
    setSaving(false)
    if (err) setError(err)
    else onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      sub={sub}
      footer={<>
        <MBtn variant="ghost" onClick={onClose}>Cancel</MBtn>
        <MBtn onClick={() => submit()} disabled={saving}>{saving ? "Saving…" : submitLabel}</MBtn>
      </>}
    >
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <MGrid>
          {fields.map((f) => {
            const span = f.span ?? (f.kind === "textarea" || f.kind === "toggle" ? 2 : undefined)
            if (f.kind === "toggle") {
              return (
                <div key={f.name} style={{ gridColumn: span ? `span ${span}` : undefined }}>
                  <MToggle on={!!values[f.name]} title={f.label} desc={f.desc} onChange={(v) => set(f.name, v)} />
                </div>
              )
            }
            const value = String(values[f.name] ?? "")
            return (
              <MField key={f.name} label={f.label} required={f.required} optional={!f.required} hint={f.hint} colSpan={span}>
                {f.kind === "select" ? (
                  <MSelect value={value} onChange={(e) => set(f.name, e.target.value)}>
                    {!f.required && <option value="">—</option>}
                    {f.required && !value && <option value="">Select…</option>}
                    {f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </MSelect>
                ) : f.kind === "date" ? (
                  <MDateInput value={value} onChange={(iso) => set(f.name, iso)} required={f.required} />
                ) : f.kind === "textarea" ? (
                  <textarea
                    value={value}
                    onChange={(e) => set(f.name, e.target.value)}
                    placeholder={f.placeholder}
                    maxLength={f.max}
                    rows={3}
                    style={{ padding: "9px 11px", border: "1px solid var(--kh-border)", borderRadius: 9, background: "var(--kh-bg)", fontSize: 13, color: "var(--kh-ink-900)", fontFamily: "inherit", resize: "vertical", outline: "none" }}
                  />
                ) : (
                  <MInput
                    type={f.kind === "number" ? "number" : "text"}
                    value={value}
                    onChange={(e) => set(f.name, e.target.value)}
                    placeholder={f.placeholder}
                    maxLength={f.max}
                  />
                )}
              </MField>
            )
          })}
        </MGrid>
        {error && (
          <div role="alert" style={{ padding: "8px 12px", background: "var(--kh-pink-bg)", borderRadius: 8, fontSize: 12.5, color: "var(--kh-pink-d)" }}>{error}</div>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
