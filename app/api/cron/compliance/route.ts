import { NextRequest, NextResponse } from "next/server"
import { StaffComplianceService } from "@/app/api/modules/staff_compliance/staff_compliance.service"

// GET /api/cron/compliance — daily (vercel.json crons). Staff checks: tells each staff member once
// per milestone (missing / expiring / expired) and sends the managers' digest (counts only),
// in-app and by email. Idempotent (notifications.dedupe_key): safe to run twice.
// Vercel sends "Authorization: Bearer $CRON_SECRET". System job across tenants, each scoped by tenant_id.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  try {
    return NextResponse.json(await StaffComplianceService.runDaily())
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: "Compliance check failed" }, { status: 500 })
  }
}
