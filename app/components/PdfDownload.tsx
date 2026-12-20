"use client"

import { useState } from "react"
import { FileDown } from "lucide-react"
import { APP_LANGUAGES, LANGUAGE_NAMES, type AppLanguage } from "@/lib/locale"

/**
 * "PDF" download with a language choice. "" = the default the server picks
 * (the family's or employee's language, else the organisation's default).
 */
export function PdfDownload({ href, label = "PDF", defaultLabel = "Family language" }: { href: string; label?: string; defaultLabel?: string }) {
  const [lang, setLang] = useState<AppLanguage | "">("")
  const url = lang ? `${href}${href.includes("?") ? "&" : "?"}lang=${lang}` : href
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <select aria-label="PDF language" value={lang} onChange={(e) => setLang(e.target.value as AppLanguage | "")}
        style={{ border: "1px solid var(--kh-border)", borderRadius: 8, padding: "6px 8px", fontSize: 12.5, background: "var(--kh-paper)", color: "var(--kh-ink-800)" }}>
        <option value="">{defaultLabel}</option>
        {APP_LANGUAGES.map((l) => <option key={l} value={l}>{LANGUAGE_NAMES[l]}</option>)}
      </select>
      <a className="kh-btn" href={url} download style={{ display: "inline-flex", alignItems: "center", gap: 6, textDecoration: "none" }}>
        <FileDown size={14} /> {label}
      </a>
    </span>
  )
}
