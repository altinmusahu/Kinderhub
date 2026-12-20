import type { Metadata } from "next"
import type { ReactNode } from "react"
import { ParentActionTokensService } from "@/app/api/modules/parent_action_tokens/parent_action_tokens.service"
import type { ParentActionPurpose } from "@/app/api/modules/parent_action_tokens/parent_action_tokens.validation"
import type { ParentActionToken } from "@/app/api/modules/parent_action_tokens/parent_action_tokens.types"
import { LinkUnavailable } from "./LinkUnavailable"
import { IncidentAckPage } from "./IncidentAckPage"

// Public: a parent opens a link from an email. No login; the token is the credential.
// Opening the page only checks the token (link previews and scanners also open it); a later
// purpose page consumes it when the parent actually confirms the action.
export const dynamic = "force-dynamic"
export const metadata: Metadata = {
  title: "Kinderhub",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

type PurposePage = (props: { token: string; record: ParentActionToken }) => ReactNode | Promise<ReactNode>

/** One page per purpose. Contract signing and consent come in later tasks. */
const PURPOSE_PAGES: Partial<Record<ParentActionPurpose, PurposePage>> = {
  incident_ack: ({ token }) => <IncidentAckPage token={token} />,
}

export default async function ParentLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const result = await ParentActionTokensService.verify(token).catch(() => ({ status: "invalid" as const }))
  if (result.status !== "valid") return <LinkUnavailable />
  const Page = PURPOSE_PAGES[result.record.purpose]
  if (!Page) return <LinkUnavailable />
  return <Page token={token} record={result.record} />
}
