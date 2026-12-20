import { NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { can } from "@/lib/permissions/can"
import { KidBookingsService } from "@/app/api/modules/kid_bookings/kid_bookings.service"
import { enrollmentErrorResponse, forbidden } from "@/app/api/enrollment/_shared"

// GET /api/classes/forecast — classes × weekdays × next 12 months (active bookings) plus the
// pipeline layer (enquiries offered / contract sent), with the rows behind each number.
export async function GET() {
  try {
    const session = await getTenant()
    if (!(await can(session, "enrollment", "view"))) return forbidden("You don't have permission to view the forecast")
    return NextResponse.json(await KidBookingsService.forecast(session.tenant_id))
  } catch (e) {
    return enrollmentErrorResponse(e, "Failed to load forecast")
  }
}
