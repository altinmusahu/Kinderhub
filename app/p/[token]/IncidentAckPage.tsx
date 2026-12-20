import { IncidentsService } from "@/app/api/modules/incidents/incidents.service"
import { INCIDENT_TYPE_LABELS, SEVERITY_LABELS } from "@/app/api/modules/incidents/incidents.types"
import { formatDateTimeDMY } from "@/app/dashboard/incidents/components/format"
import { LinkUnavailable } from "./LinkUnavailable"
import { IncidentAckForm } from "./IncidentAckForm"

const label = { fontSize: 10.5, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)", textTransform: "uppercase", letterSpacing: ".06em" } as const

function Row({ name, value }: { name: string; value: string | null }) {
  if (!value) return null
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <span style={label}>{name}</span>
      <span style={{ fontSize: 14, color: "var(--kh-ink-900)", whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{value}</span>
    </div>
  )
}

/** Parent view of an incident report + "I have read this report". Viewing does not use the link up. */
export async function IncidentAckPage({ token }: { token: string }) {
  const r = await IncidentsService.parentView(token).catch(() => null)
  if (!r) return <LinkUnavailable />
  return (
    <main style={{ minHeight: "100vh", display: "flex", justifyContent: "center", padding: "32px 16px", background: "var(--kh-bg)" }}>
      <div className="kh-card" style={{ width: "100%", maxWidth: 560, padding: "24px 22px", display: "flex", flexDirection: "column", gap: 16, height: "fit-content" }}>
        <div>
          <h1 className="kh-h1" style={{ fontSize: 26 }}>Incident report</h1>
          <p className="kh-sub" style={{ marginTop: 6 }}>{r.kita_name ?? "Your Kita"} has written this report about {r.kid_name}.</p>
        </div>
        <div className="kh-field-grid">
          <Row name="When" value={formatDateTimeDMY(r.occurred_at)} />
          <Row name="Where" value={r.location_text} />
          <Row name="Type" value={INCIDENT_TYPE_LABELS[r.incident_type]} />
          <Row name="Severity" value={SEVERITY_LABELS[r.severity]} />
        </div>
        <Row name="What happened" value={r.description} />
        <Row name="First aid given" value={r.first_aid_given} />
        <Row name="What we did" value={r.action_taken} />
        <IncidentAckForm token={token} />
      </div>
    </main>
  )
}
