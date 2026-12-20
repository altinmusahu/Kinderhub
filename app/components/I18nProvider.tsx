"use client"

import { createContext, useContext, useMemo, type ReactNode } from "react"
import { translate, type AppMessages, type Translator } from "@/lib/app-messages"
import {
  formatDateL, formatDateTimeL, formatMoneyL, formatNumberL, formatPercentL, type AppLanguage,
} from "@/lib/locale"

type I18n = {
  lang: AppLanguage
  t: Translator
  /** Swiss formatting in the user's language (de-CH / fr-CH / it-CH / en-CH). */
  fmt: {
    date: (v: string | Date | null | undefined) => string
    dateTime: (v: string | Date | null | undefined) => string
    number: (n: number, decimals?: number) => string
    money: (minor: number, currency?: string) => string
    percent: (p: number, decimals?: number) => string
  }
}

const Ctx = createContext<I18n | null>(null)

/** The dashboard's language: set once by app/dashboard/layout.tsx from the user's preference. */
export function I18nProvider({ lang, messages, children }: { lang: AppLanguage; messages: AppMessages; children: ReactNode }) {
  const value = useMemo<I18n>(() => ({
    lang,
    t: (key, vars) => translate(messages, key, vars),
    fmt: {
      date: (v) => formatDateL(lang, v),
      dateTime: (v) => formatDateTimeL(lang, v),
      number: (n, d = 0) => formatNumberL(lang, n, d),
      money: (m, c = "CHF") => formatMoneyL(lang, m, c),
      percent: (p, d = 0) => formatPercentL(lang, p, d),
    },
  }), [lang, messages])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/** Outside a provider (e.g. tests, public pages) it falls back to English keys/values. */
export function useI18n(): I18n {
  const v = useContext(Ctx)
  if (v) return v
  const lang: AppLanguage = "en"
  return {
    lang, t: (key) => key,
    fmt: {
      date: (d) => formatDateL(lang, d), dateTime: (d) => formatDateTimeL(lang, d),
      number: (n, d = 0) => formatNumberL(lang, n, d), money: (m, c = "CHF") => formatMoneyL(lang, m, c),
      percent: (p, d = 0) => formatPercentL(lang, p, d),
    },
  }
}
