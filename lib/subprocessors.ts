import { getDatabaseRegion, getFunctionsRegion } from "./hosting-region"

// The single list of third parties that process customer data on Kinderhub's behalf, shown on
// Settings → Data & privacy. Update it whenever a provider is added, removed or changes scope.

export type Subprocessor = {
  name: string
  purpose: string
  dataScope: string
  /** Company seat. */
  country: string
  /** Where the processing happens, when it differs from the seat or comes from config. */
  location?: string
  inUse: boolean
}

export function getSubprocessors(env: Record<string, string | undefined> = process.env): Subprocessor[] {
  const db = getDatabaseRegion(env)
  const fn = getFunctionsRegion(env)
  return [
    {
      name: "Vercel Inc.",
      purpose: "Application hosting and server functions",
      dataScope: "All application traffic passes through it; it doesn't store database records",
      country: "United States",
      location: fn.code ? `Functions: ${fn.label}` : undefined,
      inUse: true,
    },
    {
      name: "Supabase Inc.",
      purpose: "Database and document storage",
      dataScope: "All organisation data, including children's records and uploaded documents",
      country: "United States",
      location: `Data stored in: ${db.label}`,
      inUse: true,
    },
    {
      name: "Email provider",
      purpose: "Transactional email",
      dataScope: "Not in use — Kinderhub doesn't send email yet",
      country: "—",
      inUse: false,
    },
    {
      name: "Anthropic PBC",
      purpose: "Reading food & supply receipts, and the in-app help assistant",
      dataScope: "Receipt images, and the questions staff type into the help assistant (emails and phone numbers masked). Kinderhub never sends child, family or health records",
      country: "United States",
      inUse: true,
    },
    {
      name: "Stripe",
      purpose: "Subscription payments for your Kinderhub plan",
      dataScope: "Your organisation's billing contact and payment details — no child or family data",
      country: "United States / Ireland",
      inUse: true,
    },
  ]
}
