// Languages and Swiss formatting for the app (dashboard, PDFs, reports). Pure — server and client.
//
// A person's language: users.preferred_language / parents.preferred_language; null = the
// organisation's default (tenant_settings 'i18n'). Formatting follows the Swiss variant of the
// language (de-CH, fr-CH, it-CH, en-CH): Swiss number grouping (1’234.50; it-CH 1234.50), CHF amounts, dd.mm.yyyy dates.
// The landing page keeps its own cookie-based locales (lib/i18n.ts: en, al).

import type { Weekday } from "./bookings"

export const APP_LANGUAGES = ["de", "fr", "it", "en"] as const
export type AppLanguage = typeof APP_LANGUAGES[number]
export const DEFAULT_LANGUAGE: AppLanguage = "de"

/** Each language in its own name (for pickers). */
export const LANGUAGE_NAMES: Record<AppLanguage, string> = { de: "Deutsch", fr: "Français", it: "Italiano", en: "English" }

const TAGS: Record<AppLanguage, string> = { de: "de-CH", fr: "fr-CH", it: "it-CH", en: "en-CH" }

export function isAppLanguage(v: unknown): v is AppLanguage {
  return typeof v === "string" && (APP_LANGUAGES as readonly string[]).includes(v)
}

/** BCP 47 tag used for Intl formatting. */
export function localeTag(lang: AppLanguage): string {
  return TAGS[lang]
}

/** The first usable language of the candidates (person → organisation → German). */
export function resolveLanguage(...candidates: (string | null | undefined)[]): AppLanguage {
  for (const c of candidates) if (isAppLanguage(c)) return c
  return DEFAULT_LANGUAGE
}

/** Like resolveLanguage, limited to the languages a document exists in (e.g. payslips: de/fr/it). */
export function resolveSupported<L extends AppLanguage>(supported: readonly L[], ...candidates: (string | null | undefined)[]): L {
  for (const c of candidates) if ((supported as readonly string[]).includes(c ?? "")) return c as L
  return supported[0]
}

function toDate(value: string | Date): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  // A bare date is a calendar day: read it at noon UTC so no time zone moves it.
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00Z`) : new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

/** "21.12.2026" in every Swiss locale (en-CH too). Calendar dates aren't shifted by time zones. */
export function formatDateL(lang: AppLanguage, value: string | Date | null | undefined, fallback = "—"): string {
  if (!value) return fallback
  const d = toDate(value)
  if (!d) return fallback
  const bare = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  return new Intl.DateTimeFormat(localeTag(lang), {
    day: "2-digit", month: "2-digit", year: "numeric", timeZone: bare ? "UTC" : "Europe/Zurich",
  }).format(d)
}

/** "21.12.2026, 14:30" in Swiss time. */
export function formatDateTimeL(lang: AppLanguage, value: string | Date | null | undefined, fallback = "—"): string {
  if (!value) return fallback
  const d = toDate(value)
  if (!d) return fallback
  return new Intl.DateTimeFormat(localeTag(lang), {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Zurich",
  }).format(d)
}

export function formatNumberL(lang: AppLanguage, n: number, decimals = 0): string {
  return new Intl.NumberFormat(localeTag(lang), { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n)
}

/** Integer minor units → "CHF 1’234.50" in the language's Swiss format. */
export function formatMoneyL(lang: AppLanguage, minor: number, currency = "CHF"): string {
  return new Intl.NumberFormat(localeTag(lang), { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(minor / 100)
}

/** 60 → "60 %" (de/fr/it), "60%" (en). */
export function formatPercentL(lang: AppLanguage, percent: number, decimals = 0): string {
  return new Intl.NumberFormat(localeTag(lang), { style: "percent", minimumFractionDigits: 0, maximumFractionDigits: decimals }).format(percent / 100)
}

// 2024-01-01 was a Monday: Monday + i days gives each weekday's name in any language.
const WEEKDAY_INDEX: Record<Weekday, number> = { Monday: 0, Tuesday: 1, Wednesday: 2, Thursday: 3, Friday: 4, Saturday: 5, Sunday: 6 }

/** "Montag", "lundi", "lunedì", "Monday" (style "short": "Mo", "lun.", "lun", "Mon"). */
export function weekdayNameL(lang: AppLanguage, day: Weekday, style: "long" | "short" = "long"): string {
  const d = new Date(Date.UTC(2024, 0, 1 + WEEKDAY_INDEX[day], 12))
  return new Intl.DateTimeFormat(localeTag(lang), { weekday: style, timeZone: "UTC" }).format(d)
}

/** A list joined the language's way: "A, B und C" / "A, B et C". */
export function formatListL(lang: AppLanguage, items: string[]): string {
  return new Intl.ListFormat(localeTag(lang), { style: "long", type: "conjunction" }).format(items)
}
