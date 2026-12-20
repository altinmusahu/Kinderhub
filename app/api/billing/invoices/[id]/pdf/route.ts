import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { BillingService } from "@/app/api/modules/billing/billing.service"
import { billingErrorResponse, forbidden } from "../../../_shared"

export const runtime = "nodejs"

// GET /api/billing/invoices/:id/pdf — redirects to the stored QR-bill PDF (generated on first use).
// ?reminder=1 renders the current reminder (open amount) on the fly, not stored.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "view"))) return forbidden("You don't have permission to view billing")
    const out = await BillingService.pdf(session.tenant_id, (await params).id, { reminder: req.nextUrl.searchParams.get("reminder") === "1" })
    if ("url" in out) return NextResponse.redirect(out.url)
    return new NextResponse(new Uint8Array(out.pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${out.filename.replace(/[^A-Za-z0-9._-]/g, "_")}"`, "Cache-Control": "no-store" },
    })
  } catch (e) {
    return billingErrorResponse(e, "Failed to create the PDF")
  }
}
