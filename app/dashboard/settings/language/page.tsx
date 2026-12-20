"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Languages } from "lucide-react"
import { useI18n } from "@/app/components/I18nProvider"
import { APP_LANGUAGES, LANGUAGE_NAMES, type AppLanguage } from "@/lib/locale"

type Mine = { language: AppLanguage; preferred: AppLanguage | null; tenantDefault: AppLanguage }

const selectStyle: React.CSSProperties = {
  width: "100%", maxWidth: 320, border: "1px solid var(--kh-border)", borderRadius: 8, padding: "9px 12px",
  fontSize: 13, background: "var(--kh-paper)", color: "var(--kh-ink-800)", outline: "none",
}

/** Settings → Language: the organisation's default (settings:edit) and my own language. */
export default function LanguageSettingsPage() {
  const { t } = useI18n()
  const router = useRouter()
  const [mine, setMine] = useState<Mine | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetch("/api/me/language", { cache: "no-store" }).then((r) => r.json())
      .then((m: Mine) => { if (alive) setMine(m) })
      .catch(() => { if (alive) setError("Failed to load") })
    return () => { alive = false }
  }, [])

  async function save(url: string, body: unknown, which: string) {
    setError(null)
    setSaved(null)
    const res = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    const data = await res.json().catch(() => null)
    if (!res.ok) { setError(data?.error ?? "Something went wrong"); return }
    const next = await fetch("/api/me/language", { cache: "no-store" }).then((r) => r.json())
    setMine(next)
    setSaved(which)
    router.refresh()
  }

  if (!mine) return <div style={{ padding: 24, fontSize: 13, color: "var(--kh-ink-400)" }}>{error ?? "…"}</div>

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 720 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <Languages size={18} />
        <h1 className="kh-h1" style={{ margin: 0 }}>{t("language.title")}</h1>
      </div>
      {error && <div role="alert" style={{ background: "#FDEAEA", color: "#C0392B", borderRadius: 8, padding: "8px 12px", fontSize: 12.5 }}>{error}</div>}

      <div className="kh-card" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 8 }}>
        <label htmlFor="org-language" style={{ fontWeight: 600, fontSize: 13 }}>{t("language.orgDefault")}</label>
        <select id="org-language" style={selectStyle} value={mine.tenantDefault}
          onChange={(e) => save("/api/settings/language", { default_language: e.target.value }, "org")}>
          {APP_LANGUAGES.map((l) => <option key={l} value={l}>{LANGUAGE_NAMES[l]}</option>)}
        </select>
        <p style={{ margin: 0, fontSize: 12, color: "var(--kh-ink-500)" }}>{t("language.orgHint")}</p>
        {saved === "org" && <span style={{ fontSize: 12, color: "#3A8C50" }}>{t("language.saved")}</span>}
      </div>

      <div className="kh-card" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 8 }}>
        <label htmlFor="my-language" style={{ fontWeight: 600, fontSize: 13 }}>{t("language.mine")}</label>
        <select id="my-language" style={selectStyle} value={mine.preferred ?? ""}
          onChange={(e) => save("/api/me/language", { preferred_language: e.target.value || null }, "me")}>
          <option value="">{t("language.useDefault", { language: LANGUAGE_NAMES[mine.tenantDefault] })}</option>
          {APP_LANGUAGES.map((l) => <option key={l} value={l}>{LANGUAGE_NAMES[l]}</option>)}
        </select>
        {saved === "me" && <span style={{ fontSize: 12, color: "#3A8C50" }}>{t("language.saved")}</span>}
      </div>
    </div>
  )
}
