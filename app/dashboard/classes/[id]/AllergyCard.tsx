import Link from "next/link"
import { Heart, Printer } from "lucide-react"
import type { ClassAllergyEntry } from "@/app/api/modules/kid_health/kid_health.types"
import { AllergenChip, EpiPenMark, SeverityBadge } from "@/components/ui/HealthBadges"
import { KidAvatar } from "./ClassConsents"

export type HealthState =
  | { status: "ok"; entries: ClassAllergyEntry[] }
  | { status: "no_access" }
  | { status: "error" }

const muted = { padding: "12px 16px 14px", fontSize: 12.5, color: "var(--kh-ink-400)" } as const

// Allergies (severity-sorted, anaphylaxis first) and medical notes of children in this class.
// Data comes from kid_allergies / kid_medical_notes via KidHealthService.getClassSummary, which
// has already written the access-log rows.
export function AllergyCard({ health, classId }: { health: HealthState; classId: string }) {
  const entries = health.status === "ok" ? health.entries : []
  return (
    <div className="kh-card" style={{ borderColor: "var(--kh-pink-l)", overflow: "hidden" }}>
      <div style={{ padding: "14px 16px 10px", borderBottom: "1px solid var(--kh-ink-100)", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <Heart size={14} style={{ color: "var(--kh-pink)" }} />
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--kh-ink-800)" }}>Allergy &amp; medical</span>
        {entries.length > 0 && (
          <span style={{ fontSize: 11, fontFamily: "var(--kh-font-mono)", color: "var(--kh-pink-d)", background: "var(--kh-pink-bg)", padding: "2px 8px", borderRadius: 999 }}>
            {entries.length} {entries.length === 1 ? "child" : "children"}
          </span>
        )}
        {health.status === "ok" && (
          <Link href={`/dashboard/classes/${classId}/allergy-sheet`} className="kh-btn" style={{ marginLeft: "auto", fontSize: 11.5, padding: "4px 9px", display: "inline-flex", alignItems: "center", gap: 5, textDecoration: "none" }}>
            <Printer size={12} /> Allergy sheet
          </Link>
        )}
      </div>

      {health.status === "no_access" ? (
        <div style={muted}>Your role doesn&apos;t include access to children&apos;s health information.</div>
      ) : health.status === "error" ? (
        <div style={muted}>Health information couldn&apos;t be loaded. Try again in a moment.</div>
      ) : entries.length === 0 ? (
        <div style={muted}>No allergies or medical notes recorded for this class.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column" }}>
          {entries.map((e) => (
            <div key={e.kid_id} style={{ display: "flex", gap: 10, padding: "11px 16px", borderBottom: "1px solid var(--kh-ink-50)" }}>
              <KidAvatar kidId={e.kid_id} name={`${e.firstname} ${e.lastname}`} size={26} />
              <div style={{ display: "flex", flexDirection: "column", gap: 5, minWidth: 0, flex: 1 }}>
                <Link href={`/dashboard/kids/${e.kid_id}?tab=Health`} style={{ fontSize: 12.5, fontWeight: 600, color: "var(--kh-ink-900)", textDecoration: "none" }}>
                  {e.firstname} {e.lastname}
                </Link>
                {e.allergies.map((a) => (
                  <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", fontSize: 12, color: "var(--kh-ink-700)" }}>
                    <SeverityBadge severity={a.severity} />
                    <span style={{ fontWeight: 500 }}>{a.allergen}</span>
                    <AllergenChip category={a.allergen_category} active={false} />
                    {a.has_epipen && <EpiPenMark />}
                  </div>
                ))}
                {e.medical_notes.map((n) => (
                  <div key={n.id} style={{ fontSize: 12, color: "var(--kh-ink-600)" }}>
                    <span style={{ fontSize: 10.5, fontFamily: "var(--kh-font-mono)", textTransform: "uppercase", letterSpacing: ".06em", color: "var(--kh-ink-400)", marginRight: 6 }}>{n.type}</span>
                    {n.title}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
