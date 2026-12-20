import { cookies } from "next/headers"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { DEFAULT_LANGUAGE, resolveLanguage, type AppLanguage } from "@/lib/locale"
import { i18nSettingSchema } from "@/lib/locale-settings"

// Landing page (public site): cookie "locale", messages/en.json + messages/al.json.
// The dashboard and documents use the same JSON approach with messages/app/<lang>.json, but the
// language comes from the person (users / parents.preferred_language) or the organisation default
// (tenant_settings 'i18n'); see lib/locale.ts and lib/app-messages.ts.
export type Locale = "en" | "al"
export type Messages = typeof import("../messages/en.json")

export async function getTranslations(): Promise<Messages> {
  const cookieStore = await cookies()
  const locale = (cookieStore.get("locale")?.value ?? "en") as Locale

  if (locale === "al") {
    return (await import("../messages/al.json")).default as Messages
  }
  return (await import("../messages/en.json")).default
}

export async function getLocale(): Promise<Locale> {
  const cookieStore = await cookies()
  return (cookieStore.get("locale")?.value ?? "en") as Locale
}

// ── Dashboard / documents ───────────────────────────────────────────────────────────────────

/** The organisation's default language (tenant_settings 'i18n'); German when not set. */
export async function tenantLanguage(tenantId: string): Promise<AppLanguage> {
  const { data } = await supabaseAdmin
    .from("tenant_settings").select("value").eq("tenant_id", tenantId).eq("key", "i18n").maybeSingle()
  const parsed = i18nSettingSchema.safeParse((data as { value?: unknown } | null)?.value)
  return parsed.success ? parsed.data.default_language : DEFAULT_LANGUAGE
}

/** A staff member's language: their own choice, else the organisation's default. */
export async function userLanguage(session: { sub: string; tenant_id: string }): Promise<{ language: AppLanguage; preferred: AppLanguage | null; tenantDefault: AppLanguage }> {
  const [{ data }, tenantDefault] = await Promise.all([
    supabaseAdmin.from("users").select("preferred_language").eq("tenant_id", session.tenant_id).eq("id", session.sub).maybeSingle(),
    tenantLanguage(session.tenant_id),
  ])
  const raw = (data as { preferred_language?: string | null } | null)?.preferred_language ?? null
  const preferred = raw ? resolveLanguage(raw) : null
  return { language: preferred ?? tenantDefault, preferred, tenantDefault }
}

/** The language for documents to a family: the first active guardian with a preference, else the organisation's. */
export async function familyLanguage(tenantId: string, familyId: string | null): Promise<AppLanguage> {
  if (!familyId) return tenantLanguage(tenantId)
  const [{ data }, fallback] = await Promise.all([
    supabaseAdmin.from("parents").select("preferred_language, is_active, created_at")
      .eq("tenant_id", tenantId).eq("family_id", familyId).order("created_at", { ascending: true }),
    tenantLanguage(tenantId),
  ])
  const rows = (data ?? []) as { preferred_language: string | null; is_active: boolean | null }[]
  const preferred = rows.find((p) => p.is_active !== false && p.preferred_language)?.preferred_language
  return resolveLanguage(preferred, fallback)
}
