import { NextResponse } from "next/server"
import { ZodError } from "zod"
import {
  ChildProtectionForbiddenError, ChildProtectionInvalidError, ChildProtectionNotFoundError,
} from "@/app/api/modules/child_protection/child_protection.service"
import type { UploadFile } from "@/app/api/modules/child_protection/child_protection.types"

// Errors never echo record contents. A caller without access gets 403 before anything is looked
// up, so the answer is the same whether or not the concern exists.
export function childProtectionError(e: unknown): NextResponse {
  if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Validation error" }, { status: 400 })
  if (e instanceof ChildProtectionForbiddenError) return NextResponse.json({ error: e.message }, { status: 403 })
  if (e instanceof ChildProtectionNotFoundError) return NextResponse.json({ error: e.message }, { status: 404 })
  if (e instanceof ChildProtectionInvalidError) return NextResponse.json({ error: e.message }, { status: 400 })
  if (e instanceof Error && e.message === "Unauthorized") return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  return NextResponse.json({ error: "Something went wrong" }, { status: 500 })
}

/** JSON body, or multipart with a "data" JSON field and "files". */
export async function readEntryRequest(req: Request): Promise<{ data: unknown; files: UploadFile[] }> {
  const type = req.headers.get("content-type") ?? ""
  if (!type.includes("multipart/form-data")) return { data: await req.json().catch(() => ({})), files: [] }
  const form = await req.formData()
  const rawData = form.get("data")
  let data: unknown = {}
  try { data = typeof rawData === "string" ? JSON.parse(rawData) : {} } catch { data = {} }
  const files: UploadFile[] = []
  for (const f of form.getAll("files")) {
    if (typeof f === "string") continue
    files.push({ name: f.name, type: f.type, size: f.size, bytes: new Uint8Array(await f.arrayBuffer()) })
  }
  return { data, files }
}
