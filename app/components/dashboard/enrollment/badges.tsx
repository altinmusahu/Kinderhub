import { STAGE_LABELS, type WaitlistStage } from "@/app/api/modules/waitlist/waitlist.types"
import { CONTRACT_STATUS_LABELS, type ContractStatus } from "@/app/api/modules/contracts/contracts.types"
import { BOOKING_STATUS_LABELS, type BookingStatus } from "@/app/api/modules/kid_bookings/kid_bookings.types"

const pill = { display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, fontWeight: 500, borderRadius: 999, padding: "2px 8px", whiteSpace: "nowrap" } as const

type Tone = { bg: string; color: string }
const GREY: Tone = { bg: "var(--kh-ink-50)", color: "var(--kh-ink-600)" }
const AMBER: Tone = { bg: "#FEF3E2", color: "#B07A1A" }
const BLUE: Tone = { bg: "#EAF1FB", color: "#2F5E9E" }
const GREEN: Tone = { bg: "var(--kh-sage-bg)", color: "var(--kh-sage-d)" }
const PEACH: Tone = { bg: "var(--kh-peach-bg)", color: "var(--kh-peach-d)" }
const RED: Tone = { bg: "#FDEAEA", color: "#C0392B" }

export const STAGE_TONE: Record<WaitlistStage, Tone> = {
  enquiry: GREY, tour_booked: AMBER, tour_done: AMBER, offered: BLUE, contract_sent: PEACH,
  signed: GREEN, declined: RED, withdrawn: GREY,
}
const CONTRACT_TONE: Record<ContractStatus, Tone> = {
  draft: GREY, sent: AMBER, partially_signed: PEACH, signed: GREEN, void: RED,
}
const BOOKING_TONE: Record<BookingStatus, Tone> = { planned: BLUE, active: GREEN, ended: GREY }

export function StagePill({ stage }: { stage: WaitlistStage }) {
  const t = STAGE_TONE[stage]
  return <span style={{ ...pill, background: t.bg, color: t.color }}>{STAGE_LABELS[stage]}</span>
}

export function ContractStatusPill({ status }: { status: ContractStatus }) {
  const t = CONTRACT_TONE[status] ?? GREY
  return <span style={{ ...pill, background: t.bg, color: t.color }}>{CONTRACT_STATUS_LABELS[status] ?? status}</span>
}

export function BookingStatusPill({ status }: { status: BookingStatus }) {
  const t = BOOKING_TONE[status]
  return <span style={{ ...pill, background: t.bg, color: t.color }}>{BOOKING_STATUS_LABELS[status]}</span>
}

export function ScoreBadge({ score, title }: { score: number; title?: string }) {
  return (
    <span title={title ?? "Priority score"} style={{ ...pill, background: "var(--kh-marigold-bg)", color: "var(--kh-marigold-d)", fontFamily: "var(--kh-font-mono)", fontWeight: 600 }}>
      {score} pts
    </span>
  )
}
