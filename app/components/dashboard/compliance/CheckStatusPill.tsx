import { CHECK_STATUS_LABELS, type CheckStatus } from "@/lib/staff-compliance"

export const CHECK_TONE: Record<CheckStatus, { bg: string; color: string }> = {
  ok: { bg: "var(--kh-sage-bg)", color: "var(--kh-sage-d)" },
  expiring: { bg: "#FEF3E2", color: "#B07A1A" },
  unverified: { bg: "#EEF1F8", color: "#4A5A85" },
  missing: { bg: "#FDEAEA", color: "#C0392B" },
  expired: { bg: "#FDEAEA", color: "#C0392B" },
}

export function CheckStatusPill({ status, children }: { status: CheckStatus; children?: React.ReactNode }) {
  const t = CHECK_TONE[status]
  return (
    <span className="kh-pill" style={{ background: t.bg, color: t.color, whiteSpace: "nowrap" }}>
      <span className="kh-pill-dot" style={{ background: t.color }} />
      {children ?? CHECK_STATUS_LABELS[status]}
    </span>
  )
}
