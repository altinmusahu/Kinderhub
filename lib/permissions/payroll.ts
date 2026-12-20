import type { SessionPayload } from "@/lib/auth"
import { getMyPermissionLevel } from "./can"

// AHV visibility remains independent of payroll management.

/** May the caller see this staff member's AHV/AVS number unmasked? Everyone may see their own. */
export async function canViewStaffAhv(session: SessionPayload, staffId?: string): Promise<boolean> {
  if (staffId && staffId === session.sub) return true
  return (await getMyPermissionLevel(session, "staff")) === "full"
}

/** May the caller set or change a staff member's AHV/AVS number? */
export async function canEditStaffAhv(session: SessionPayload): Promise<boolean> {
  return (await getMyPermissionLevel(session, "staff")) === "full"
}

export async function canViewStaffPay(session: SessionPayload, staffId?: string): Promise<boolean> {
  if (staffId === session.sub) return true
  const level = await getMyPermissionLevel(session, "payroll")
  return level === "full" || level === "edit" || level === "view"
}
