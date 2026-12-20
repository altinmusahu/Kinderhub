import { NextResponse } from "next/server"
import { ZodError } from "zod"
import { getTenant } from "@/lib/get-tenant"
import { can, type PermissionAction } from "@/lib/permissions/can"
import type { SessionPayload } from "@/lib/auth"
import { PayrollError } from "../modules/payroll/payroll.types"

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" }
export const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers })
export const download = (data: string | Buffer, type: string, filename: string) =>
  new Response(typeof data === "string" ? data : new Uint8Array(data), {
    headers: { ...headers, "Content-Type": type, "Content-Disposition": `attachment; filename="${filename}"` },
  })

export async function payroll(action: PermissionAction | "personal", handler: (s: SessionPayload) => Promise<Response>) {
  try {
    const session = await getTenant()
    if (action !== "personal" && !(await can(session, "payroll", action))) return json({ error: "Payroll access required" }, 403)
    return await handler(session)
  } catch (e) {
    if (e instanceof PayrollError) return json({ error: e.message }, e.status)
    if (e instanceof Error && e.message === "Unauthorized") return json({ error: "Sign in again" }, 401)
    if (e instanceof ZodError) return json({ error: e.issues[0]?.message ?? "Invalid payroll input" }, 400)
    if (e instanceof SyntaxError) return json({ error: "Invalid request body" }, 400)
    // Never echo database, storage or audit payloads to the browser.
    return json({ error: "Payroll is unavailable. Check the setup and try again." }, 500)
  }
}
