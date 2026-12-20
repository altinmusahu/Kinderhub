// Shared bits for routes that return a generated PDF in the reader's language.

import { isAppLanguage, type AppLanguage } from "@/lib/locale"

/** ?lang= when it names an app language, else null (the caller then uses the person's language). */
export function requestedLanguage(url: string | URL): AppLanguage | null {
  const raw = new URL(url).searchParams.get("lang")
  return raw && isAppLanguage(raw) ? raw : null
}

/** A private, never-cached PDF download. */
export function pdfResponse(pdf: Buffer, filename: string): Response {
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename.replace(/[^\w.-]+/g, "-")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
