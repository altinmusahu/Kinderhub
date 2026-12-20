import { z } from "zod"
import { APP_LANGUAGES, DEFAULT_LANGUAGE } from "./locale"

/** tenant_settings 'i18n': the organisation's default language (UI + documents). */
export const i18nSettingSchema = z.object({
  default_language: z.enum(APP_LANGUAGES, { message: "Unknown language" }),
}).strict()
export type I18nSetting = z.infer<typeof i18nSettingSchema>
export const DEFAULT_I18N: I18nSetting = { default_language: DEFAULT_LANGUAGE }

/** A person's preferred_language: a language, or null for the organisation's default. */
export const preferredLanguageSchema = z.enum(APP_LANGUAGES, { message: "Unknown language" }).nullable()
