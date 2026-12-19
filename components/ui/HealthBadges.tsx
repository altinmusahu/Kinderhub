import { Syringe } from "lucide-react"
import { ALLERGEN_LABELS, SEVERITY_LABELS, type AllergenCategory, type Severity } from "@/lib/kid-health"

const SEVERITY_TONE: Record<Severity, { bg: string; color: string }> = {
  anaphylaxis: { bg: "#FDE2E2", color: "#B42318" },
  severe: { bg: "var(--kh-pink-bg)", color: "var(--kh-pink-d)" },
  moderate: { bg: "#FEF3E2", color: "#B07A1A" },
  mild: { bg: "var(--kh-ink-50)", color: "var(--kh-ink-600)" },
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  const t = SEVERITY_TONE[severity]
  return (
    <span style={{ fontSize: 10.5, fontWeight: 600, padding: "2px 8px", borderRadius: 999, background: t.bg, color: t.color, whiteSpace: "nowrap", textTransform: "uppercase", letterSpacing: ".04em" }}>
      {SEVERITY_LABELS[severity]}
    </span>
  )
}

export function EpiPenMark() {
  return (
    <span title="Carries an EpiPen" aria-label="Carries an EpiPen" style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 10.5, fontWeight: 600, color: "#B42318", whiteSpace: "nowrap" }}>
      <Syringe size={12} /> EpiPen
    </span>
  )
}

export function AllergenChip({ category, active = true }: { category: AllergenCategory | string; active?: boolean }) {
  return (
    <span style={{
      fontSize: 11, padding: "2px 8px", borderRadius: 999, whiteSpace: "nowrap",
      background: active ? "var(--kh-pink-bg)" : "var(--kh-ink-50)", color: active ? "var(--kh-pink-d)" : "var(--kh-ink-500)",
    }}>
      {ALLERGEN_LABELS[category as AllergenCategory] ?? category}
    </span>
  )
}
