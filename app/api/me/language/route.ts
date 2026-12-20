import { NextRequest, NextResponse } from "next/server"
import { z, ZodError } from "zod"
import { getTenant } from "@/lib/get-tenant"
import { logActivity } from "@/lib/log-activity"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { userLanguage } from "@/lib/i18n"
import { preferredLanguageSchema } from "@/lib/locale-settings"

const bodySchema = z.object({ preferred_language: preferredLanguageSchema }).strict()

// GET /api/me/language — { language, preferred, tenantDefault } for the logged-in staff member.
export async function GET() {
  try {
    const session = await getTenant()
    return NextResponse.json(await userLanguage(session))
  } catch (e) {
    const status = e instanceof Error && e.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: status === 401 ? "Unauthorized" : "Failed to load the language" }, { status })
  }
}

// PUT /api/me/language — { preferred_language: "de" | "fr" | "it" | "en" | null }. Everyone may set their own.
export async function PUT(req: NextRequest) {
  try {
    const session = await getTenant()
    const { preferred_language } = bodySchema.parse(await req.json().catch(() => ({})))
    const { error } = await supabaseAdmin.from("users").update({ preferred_language })
      .eq("tenant_id", session.tenant_id).eq("id", session.sub)
    if (error) throw new Error(error.message)
    logActivity(session, "updated", "Staff", undefined, { id: session.sub },
      { action: "language_changed", metadata: { language: preferred_language } })
    return NextResponse.json(await userLanguage(session))
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Validation error" }, { status: 400 })
    const status = e instanceof Error && e.message === "Unauthorized" ? 401 : 500
    return NextResponse.json({ error: status === 401 ? "Unauthorized" : "Failed to save the language" }, { status })
  }
}
