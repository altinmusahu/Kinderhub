import { NextRequest, NextResponse } from "next/server"
import { KidBookingsService } from "@/app/api/modules/kid_bookings/kid_bookings.service"

// GET /api/cron/bookings — daily (vercel.json crons). Ends bookings past their end date and moves
// kids.class_id to the booking active today. Vercel sends "Authorization: Bearer $CRON_SECRET".
// System job across tenants: each tenant's rows are read and written scoped by its tenant_id.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  try {
    return NextResponse.json(await KidBookingsService.syncDaily())
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: "Booking sync failed" }, { status: 500 })
  }
}
