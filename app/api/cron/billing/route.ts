import { NextRequest, NextResponse } from "next/server"
import { BillingDunningService } from "@/app/api/modules/billing/billing-dunning.service"

export const maxDuration = 300

// GET /api/cron/billing — daily (vercel.json crons): marks overdue invoices and sends the next
// reminder level (dunning) when enabled. Idempotent: safe to run twice.
// Vercel sends "Authorization: Bearer $CRON_SECRET". System job across tenants, each scoped by tenant_id.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  try {
    return NextResponse.json(await BillingDunningService.runDaily())
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: "Billing job failed" }, { status: 500 })
  }
}
