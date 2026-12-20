import { ContractsService } from "@/app/api/modules/contracts/contracts.service"
import { formatDate } from "@/components/ui/helper"
import { LinkUnavailable } from "./LinkUnavailable"
import { ContractSignForm } from "./ContractSignForm"

const label = { fontSize: 10.5, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)", textTransform: "uppercase", letterSpacing: ".06em" } as const

function Row({ name, value }: { name: string; value: string | null }) {
  if (!value) return null
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <span style={label}>{name}</span>
      <span style={{ fontSize: 14, color: "var(--kh-ink-900)" }}>{value}</span>
    </div>
  )
}

/** Guardian view of a childcare contract + signature. Viewing does not use the link up. */
export async function ContractSignPage({ token }: { token: string }) {
  const c = await ContractsService.parentView(token).catch(() => null)
  if (!c) return <LinkUnavailable />
  return (
    <main style={{ minHeight: "100vh", display: "flex", justifyContent: "center", padding: "32px 16px", background: "var(--kh-bg)" }}>
      <div className="kh-card" style={{ width: "100%", maxWidth: 680, padding: "24px 22px", display: "flex", flexDirection: "column", gap: 16, height: "fit-content" }}>
        <div>
          <h1 className="kh-h1" style={{ fontSize: 26 }}>Childcare contract</h1>
          <p className="kh-sub" style={{ marginTop: 6 }}>
            {c.kita_name ?? "Your Kita"} asks you, {c.guardian_name}, to sign the contract for {c.kid_name}.
          </p>
        </div>
        <div className="kh-field-grid">
          <Row name="Contract" value={c.contract_number} />
          <Row name="Start" value={formatDate(c.valid_from)} />
          <Row name="End" value={c.valid_until ? formatDate(c.valid_until) : "Open-ended"} />
          <Row name="Days" value={c.days} />
          <Row name="Care" value={c.care_percentage !== null ? `${c.care_percentage}%` : null} />
          <Row name="Monthly fee" value={c.monthly_fee_label} />
        </div>
        <div
          tabIndex={0}
          aria-label="Contract text"
          style={{ maxHeight: 380, overflowY: "auto", padding: "14px 16px", border: "1px solid var(--kh-border)", borderRadius: 10, background: "var(--kh-paper)", fontSize: 13.5, lineHeight: 1.6, whiteSpace: "pre-wrap", color: "var(--kh-ink-800)" }}
        >
          {c.body ?? "The contract text could not be loaded. Please contact your Kita before signing."}
        </div>
        {c.signers.length > 1 && (
          <div style={{ fontSize: 13, color: "var(--kh-ink-600)" }}>
            Every guardian signs separately:{" "}
            {c.signers.map((s, i) => <span key={i}>{i > 0 && ", "}{s.name} {s.signed ? "(signed)" : "(not yet)"}</span>)}
          </div>
        )}
        {c.body ? <ContractSignForm purposes={c.purposes} token={token} guardianName={c.guardian_name} /> : null}
      </div>
    </main>
  )
}
