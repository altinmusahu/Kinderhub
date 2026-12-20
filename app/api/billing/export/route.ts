import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { logActivity } from "@/lib/log-activity"
import { BillingExportService } from "@/app/api/modules/billing/billing-dunning.service"
import { exportQuerySchema } from "@/app/api/modules/billing/billing.validation"
import { billingErrorResponse, forbidden } from "../_shared"

// GET /api/billing/export?from=YYYY-MM-DD&to=YYYY-MM-DD — accounting journal CSV.
export async function GET(req: NextRequest) {
  try {
    const session = await getTenant()
    if (!(await can(session, "billing", "full"))) return forbidden("Only billing managers can export the journal")
    const q = exportQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams))
    const { csv, rows } = await BillingExportService.journal(session.tenant_id, q.from, q.to)
    logActivity(session, "exported", "Billing export", `${q.from} – ${q.to}`, { id: null }, { metadata: { rows } })
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="journal_${q.from}_${q.to}.csv"`,
        "Cache-Control": "no-store",
      },
    })
  } catch (e) {
    return billingErrorResponse(e, "Failed to export")
  }
}
