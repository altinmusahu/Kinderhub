"use client"

import { useState } from "react"
import { LANGUAGES, decisionsFor, type Purpose, type Choices, type ConsentLanguage, type ConsentStatus } from "@/lib/consent"

const labels = {
  en: ["No change", "Grant", "Deny", "Withdraw"],
  de: ["Unverändert", "Zustimmen", "Ablehnen", "Widerrufen"],
  fr: ["Sans changement", "Accepter", "Refuser", "Retirer"],
  it: ["Nessuna modifica", "Acconsento", "Rifiuto", "Revoco"],
  al: ["Pa ndryshim", "Pranoj", "Refuzoj", "Tërheq pëlqimin"],
}

export function useConsentFields(purposes: Purpose[]) {
  const [choices, setChoices] = useState<Choices>({})
  const [language, setLanguage] = useState<ConsentLanguage>("en")
  return {
    language, decisions: decisionsFor(purposes, choices),
    fields: (
      <div className="grid min-w-0 gap-2">
        <label className="flex flex-wrap items-center justify-between gap-2 text-sm">
          Consent language
          <select className="kh-input" style={{ width: "auto" }} value={language}
            onChange={e => setLanguage(e.target.value as ConsentLanguage)}>
            {Object.entries(LANGUAGES).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
          </select>
        </label>
        {purposes.map(p => (
          <label key={p.key} lang={language === "al" ? "sq" : language}
            className="flex flex-wrap items-center gap-2 border-t border-[var(--kh-border)] py-2 text-sm">
            <span className="min-w-0 flex-[1_1_240px] [overflow-wrap:anywhere]">
              {p.text[language]} <small className="text-[var(--kh-ink-500)]">v{p.version}</small>
            </span>
            <select className="kh-input" style={{ flex: "1 0 150px", maxWidth: "100%" }} value={choices[p.key] ?? ""}
              onChange={e => setChoices({ ...choices, [p.key]: (e.target.value || undefined) as ConsentStatus | undefined })}>
              {["", "granted", "denied", "withdrawn"].map((value, i) =>
                <option key={value} value={value}>{labels[language][i]}</option>)}
            </select>
          </label>
        ))}
      </div>
    ),
  }
}
