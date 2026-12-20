import type { SessionPayload } from "@/lib/auth"
import { can } from "@/lib/permissions/can"

// Not a route (no route.ts). Contracts are billing documents and, since weekday places, also
// enrollment documents: either resource's view level may read them.
export async function canViewContracts(session: SessionPayload): Promise<boolean> {
  return (await can(session, "billing", "view")) || (await can(session, "enrollment", "view"))
}
