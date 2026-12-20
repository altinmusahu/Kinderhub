"use client"

import { Analytics } from "@vercel/analytics/next"
import { redactParentLink } from "@/lib/parent-link"

// Analytics with /p/<token> parent links redacted (see lib/parent-link.ts).

export default function RedactedAnalytics() {
  return <Analytics beforeSend={(event) => ({ ...event, url: redactParentLink(event.url) })} />
}
