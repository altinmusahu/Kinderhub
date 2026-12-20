import { describe, expect, it } from "vitest"
import {
  APP_LANGUAGES, formatDateL, formatDateTimeL, formatListL, formatMoneyL, formatPercentL, isAppLanguage, resolveLanguage,
  resolveSupported, weekdayNameL,
} from "@/lib/locale"
import { getAppMessages, translate, translator, type AppMessages } from "@/lib/app-messages"
import { preferredLanguageSchema, i18nSettingSchema } from "@/lib/locale-settings"
import { parentLanguageSchema } from "@/app/api/modules/parents/parents.validation"
import de from "@/messages/app/de.json"
import fr from "@/messages/app/fr.json"
import it_ from "@/messages/app/it.json"
import en from "@/messages/app/en.json"

const sp = (s: string) => s.replace(/[\u00A0\u202F]/g, " ")

function keys(o: unknown, prefix = ""): string[] {
  return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) =>
    v && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`])
}
function placeholders(o: unknown, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    if (v && typeof v === "object") Object.assign(out, placeholders(v, `${prefix}${k}.`))
    else out[`${prefix}${k}`] = [...String(v).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",")
  }
  return out
}

describe("Swiss formatting per language", () => {
  it("formats dates as dd.mm.yyyy in every language, without time-zone shifts for calendar dates", () => {
    for (const l of APP_LANGUAGES) expect(formatDateL(l, "2026-12-21")).toBe("21.12.2026")
    expect(formatDateL("de", "2026-01-01")).toBe("01.01.2026")
    expect(formatDateL("de", null)).toBe("—")
    // 23:30 UTC is already the next day in Zurich.
    expect(formatDateTimeL("de", "2026-12-21T23:30:00Z")).toContain("22.12.2026")
  })
  it("formats money per language with CHF and Swiss grouping", () => {
    expect(sp(formatMoneyL("de", 123450))).toMatch(/^CHF 1['’]234\.50$/)
    expect(sp(formatMoneyL("fr", 123450))).toMatch(/^1.234\.50 CHF$/)
    expect(sp(formatMoneyL("it", 123450))).toMatch(/^CHF 1.?234\.50$/)
    expect(sp(formatMoneyL("en", 50))).toBe("CHF 0.50")
  })
  it("names weekdays and lists in the language", () => {
    expect(weekdayNameL("de", "Monday")).toBe("Montag")
    expect(weekdayNameL("fr", "Wednesday")).toBe("mercredi")
    expect(weekdayNameL("it", "Friday")).toBe("venerdì")
    expect(weekdayNameL("en", "Sunday")).toBe("Sunday")
    expect(formatListL("de", ["Anna", "Ben"])).toBe("Anna und Ben")
    expect(formatListL("fr", ["Anna", "Ben"])).toBe("Anna et Ben")
    expect(sp(formatPercentL("de", 60))).toBe("60%")
  })
})

describe("language resolution", () => {
  it("takes the first supported candidate, else German", () => {
    expect(resolveLanguage(null, "fr", "it")).toBe("fr")
    expect(resolveLanguage("al", undefined)).toBe("de")
    expect(resolveSupported(["de", "fr", "it"] as const, "en", "it")).toBe("it")
    expect(resolveSupported(["de", "fr", "it"] as const, "en")).toBe("de")
    expect(isAppLanguage("it")).toBe(true)
    expect(isAppLanguage("al")).toBe(false)
  })
  it("validates preferred languages and the organisation default", () => {
    expect(preferredLanguageSchema.parse(null)).toBeNull()
    expect(preferredLanguageSchema.safeParse("al").success).toBe(false)
    expect(parentLanguageSchema.parse({}).preferred_language).toBeUndefined()
    expect(parentLanguageSchema.parse({ preferred_language: "fr" }).preferred_language).toBe("fr")
    expect(parentLanguageSchema.safeParse({ preferred_language: "xx" }).success).toBe(false)
    expect(i18nSettingSchema.safeParse({ default_language: "it" }).success).toBe(true)
    expect(i18nSettingSchema.safeParse({ default_language: "es" }).success).toBe(false)
  })
})

describe("app messages", () => {
  it("has the same keys and placeholders in every language", () => {
    const ref = keys(en).sort()
    const refVars = placeholders(en)
    for (const m of [de, fr, it_]) {
      expect(keys(m).sort()).toEqual(ref)
      expect(placeholders(m)).toEqual(refVars)
    }
  })
  it("interpolates and falls back to English, then to the key", () => {
    const t = translator("de")
    expect(t("supervision.generatedOn", { date: "21.12.2026" })).toContain("21.12.2026")
    expect(t("nav.settings")).toBe(de.nav.settings)
    const partial = { ...getAppMessages("de"), nav: {} } as unknown as AppMessages
    expect(translate(partial, "nav.settings")).toBe(en.nav.settings)
    expect(translate(partial, "no.such.key")).toBe("no.such.key")
  })
})
