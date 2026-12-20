// Dashboard / document messages (messages/app/<lang>.json), same JSON-file approach as the landing
// page (lib/i18n.ts). Pure: usable in route handlers, PDF renderers and tests. Client components
// get the messages of the user's language through I18nProvider (app/components/I18nProvider.tsx).

import en from "../messages/app/en.json"
import de from "../messages/app/de.json"
import fr from "../messages/app/fr.json"
import it from "../messages/app/it.json"
import type { AppLanguage } from "./locale"

export type AppMessages = typeof en

const ALL: Record<AppLanguage, AppMessages> = { en, de, fr, it }

export function getAppMessages(lang: AppLanguage): AppMessages {
  return ALL[lang] ?? ALL.de
}

/** "supervision.capacityWarning" + { capacity: 40 } → the text in that language (English, then the key, as fallback). */
export function translate(messages: AppMessages, key: string, vars?: Record<string, string | number>): string {
  const pick = (m: unknown) => key.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), m)
  const raw = pick(messages) ?? pick(en)
  const text = typeof raw === "string" ? raw : key
  return vars ? text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m)) : text
}

export type Translator = (key: string, vars?: Record<string, string | number>) => string

export function translator(lang: AppLanguage): Translator {
  const m = getAppMessages(lang)
  return (key, vars) => translate(m, key, vars)
}
