import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { BillingPaymentsService } from "@/app/api/modules/billing/billing-payments.service"
import { billingErrorResponse, forbidden } from "../_shared"

export const runtime = "nodejs"
export const maxDuration = 60
const MAX_BYTES = 10 * 1024 * 1024

// POST /api/billing/bank-import (multipart "file": camt.054 / camt.053 XML) — imports credits,
// auto-matches by QR / SCOR reference; the rest goes to the match queue. Re-uploads are ignored.
export async function POST(req: Request) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "edit"))) return forbidden()
    const form = await req.formData().catch(() => null)
    const file = form?.get("file")
    if (!(file instanceof File)) return NextResponse.json({ error: "Choose a camt.053 or camt.054 file" }, { status: 400 })
    if (file.size > MAX_BYTES) return NextResponse.json({ error: "The file is larger than 10 MB" }, { status: 400 })
    const out = await BillingPaymentsService.importCamt({ tenantId: session.tenant_id, userId: session.sub }, await file.text())
    logActivity(session, "added", "Bank import", file.name.slice(0, 100), { id: null }, {
      metadata: { kind: out.kind, imported: out.imported, matched: out.matched, unmatched: out.unmatched, duplicates: out.duplicates },
    })
    return NextResponse.json(out)
  } catch (e) {
    return billingErrorResponse(e, "Failed to import the bank file")
  }
}
