import { getDatabaseRegion } from "@/lib/hosting-region"
import { getSubprocessors } from "@/lib/subprocessors"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { verifyToken, cookieName } from "@/lib/auth"
import { isOwner } from "@/lib/permissions/kid-access"
import DataPrivacyClient from "./DataPrivacyClient"

// Server wrapper: the processing region and subprocessor list come from server config
// (SUPABASE_REGION / VERCEL_REGION), so they can't be read in the client component.
export const dynamic = "force-dynamic"

export default async function DataPrivacySettingsPage() {
  const token = (await cookies()).get(cookieName())?.value ?? null
  if (!token) redirect("/login")
  const session = await verifyToken(token)
  if (!session) redirect("/login")
  // Only decides whether the button is shown; /api/children/health-export checks again.
  const owner = await isOwner(session)
  return <DataPrivacyClient databaseRegion={getDatabaseRegion()} subprocessors={getSubprocessors()} isOwner={owner} />
}
