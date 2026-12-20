import { AlertTriangle } from "lucide-react"
import { SEVERITY_LABELS, STATUS_LABELS, type IncidentSeverity, type IncidentStatus } from "@/app/api/modules/incidents/incidents.types"

const SEVERITY_TONE: Record<IncidentSeverity, { bg: string; color: string }> = {
  minor: { bg: "var(--kh-sage-bg)", color: "var(--kh-sage-d)" },
  moderate: { bg: "#FEF3E2", color: "#B07A1A" },
  serious: { bg: "#FDEAEA", color: "#C0392B" },
}
const STATUS_TONE: Record<IncidentStatus, { bg: string; color: string }> = {
  draft: { bg: "var(--kh-ink-50)", color: "var(--kh-ink-600)" },
  submitted: { bg: "#FEF3E2", color: "#B07A1A" },
  reviewed: { bg: "#EAF1FB", color: "#2F5E9E" },
  acknowledged: { bg: "var(--kh-sage-bg)", color: "var(--kh-sage-d)" },
  closed: { bg: "var(--kh-ink-50)", color: "var(--kh-ink-500)" },
}
const pill = { display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, fontWeight: 500, borderRadius: 999, padding: "2px 8px", whiteSpace: "nowrap" } as const

export function SeverityPill({ severity }: { severity: IncidentSeverity }) {
  const t = SEVERITY_TONE[severity]
  return <span style={{ ...pill, background: t.bg, color: t.color }}>{severity === "serious" && <AlertTriangle size={11} />}{SEVERITY_LABELS[severity]}</span>
}

export function StatusPill({ status }: { status: IncidentStatus }) {
  const t = STATUS_TONE[status]
  return <span style={{ ...pill, background: t.bg, color: t.color }}>{STATUS_LABELS[status]}</span>
}
