"use client"

import { useRef, useState } from "react"
import type { CSSProperties } from "react"
import { Calendar } from "lucide-react"
import { displayToIso, isoToDisplay } from "./helper"

type Props = {
  /** Controlled value, ISO "yyyy-mm-dd" ("" when empty). */
  value?: string
  /** Uncontrolled initial value, ISO "yyyy-mm-dd". */
  defaultValue?: string
  /** Called with the ISO date, or "" while the typed date is incomplete or invalid. */
  onChange?: (iso: string) => void
  /** Adds a hidden input with this name holding the ISO value, for forms read with FormData. */
  name?: string
  id?: string
  required?: boolean
  disabled?: boolean
  autoFocus?: boolean
  /** Style for the visible text input. */
  style?: CSSProperties
}

/**
 * Turns what the user typed into "dd/mm/yyyy": slashes are added while typing forward,
 * "5/6/2021" or "05.06.2021" are padded and normalized, and anything else is reduced to digits.
 */
function mask(raw: string, prev: string): string {
  const full = /^(\d{1,2})\D(\d{1,2})\D(\d{4})$/.exec(raw.trim())
  if (full) return `${full[1].padStart(2, "0")}/${full[2].padStart(2, "0")}/${full[3]}`

  const forward = raw.length > prev.length
  if (forward && /\D$/.test(raw)) {
    const parts = raw.slice(0, -1).split(/\D/)
    if (parts.length <= 2 && parts.every(p => /^\d{1,2}$/.test(p))) return parts.map(p => p.padStart(2, "0")).join("/") + "/"
  }

  const digits = raw.replace(/\D/g, "").slice(0, 8)
  let out = digits.slice(0, 2)
  if (digits.length > 2) out += "/" + digits.slice(2, 4)
  if (digits.length > 4) out += "/" + digits.slice(4)
  if (forward && (digits.length === 2 || digits.length === 4)) out += "/"
  return out
}

/** A date field that always reads and types as dd/mm/yyyy, whatever the browser's locale. */
export function DateInput({ value, defaultValue, onChange, name, id, required, disabled, autoFocus, style }: Props) {
  const [text, setText] = useState(() => isoToDisplay(value ?? defaultValue))
  const [lastValue, setLastValue] = useState(value)
  const picker = useRef<HTMLInputElement>(null)

  // Follow changes made by the parent (e.g. a form reset), but not the echo of our own typing.
  if (value !== lastValue) {
    setLastValue(value)
    if ((value ?? "") !== displayToIso(text)) setText(isoToDisplay(value))
  }

  const iso = displayToIso(text)

  function update(next: string, el?: HTMLInputElement) {
    setText(next)
    const nextIso = displayToIso(next)
    el?.setCustomValidity(next && !nextIso ? "Enter a valid date as dd/mm/yyyy" : "")
    onChange?.(nextIso)
  }

  function openPicker() {
    const el = picker.current
    if (!el) return
    try { el.showPicker() } catch { el.focus(); el.click() }
  }

  return (
    <span style={{ position: "relative", display: "block", width: "100%" }}>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="dd/mm/yyyy"
        maxLength={10}
        value={text}
        onChange={e => update(mask(e.target.value, text), e.target)}
        required={required}
        disabled={disabled}
        autoFocus={autoFocus}
        style={{ ...style, paddingRight: 30, fontVariantNumeric: "tabular-nums" }}
      />
      {name && <input type="hidden" name={name} value={iso} />}

      {!disabled && (
        <>
          <button
            type="button"
            aria-label="Pick a date"
            tabIndex={-1}
            onClick={openPicker}
            style={{
              position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)",
              width: 22, height: 22, display: "flex", alignItems: "center", justifyContent: "center",
              border: "none", background: "none", color: "var(--kh-ink-400)", cursor: "pointer", padding: 0,
            }}
          >
            <Calendar size={14} />
          </button>
          {/* Native picker, used only for its calendar pop-up; the visible field stays dd/mm/yyyy. */}
          <input
            ref={picker}
            type="date"
            tabIndex={-1}
            aria-hidden
            value={iso}
            onChange={e => update(isoToDisplay(e.target.value))}
            style={{ position: "absolute", right: 0, bottom: 0, width: 1, height: 1, opacity: 0, pointerEvents: "none", border: 0, padding: 0 }}
          />
        </>
      )}
    </span>
  )
}
