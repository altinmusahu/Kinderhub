import type { SessionPayload } from "@/lib/auth"
import { getMyPermissionLevel } from "./can"

// Payroll authority = "full" on staff: the level that already gates salary changes
// (POST/DELETE /api/users/:id/salary). It decides who sees a staff member's AHV/AVS number
// unmasked and who may change it. There is no separate payroll resource in the catalog.

/** May the caller see this staff member's AHV/AVS number unmasked? Everyone may see their own. */
export async function canViewStaffAhv(session: SessionPayload, staffId?: string): Promise<boolean> {
  if (staffId && staffId === session.sub) return true
  return (await getMyPermissionLevel(session, "staff")) === "full"
}

/** May the caller set or change a staff member's AHV/AVS number? */
export async function canEditStaffAhv(session: SessionPayload): Promise<boolean> {
  return (await getMyPermissionLevel(session, "staff")) === "full"
}

/** May the caller see this staff member's salary? Same rule as the AHV/AVS number. */
export const canViewStaffPay = canViewStaffAhv
