"use client"

import { useMemo, useState } from "react"
import { UserPlus } from "lucide-react"
import { MBtn, MDateInput, MField, MGrid, MInput, MSection, MSegmented, MSelect, MToggle, Modal } from "@/components/ui/Modal"
import { DaysEditor } from "@/app/components/dashboard/enrollment/DaysEditor"
import { ENQUIRY_SOURCES, SOURCE_LABELS, type PipelineEntry } from "@/app/api/modules/waitlist/waitlist.types"
import { carePercentage, type BookingDays } from "@/lib/bookings"
import { formatDate } from "@/components/ui/helper"
import { errorOf, type EnrollmentContext } from "./types"

const MODES = ["New family", "Child already in Kinderhub"]

export function NewEnquiryModal({ ctx, defaultClassId, onClose, onCreated }: {
  ctx: EnrollmentContext
  defaultClassId: string | null
  onClose: () => void
  onCreated: (e: PipelineEntry) => void
}) {
  const [mode, setMode] = useState(MODES[0])
  const [kidId, setKidId] = useState("")
  const [kidQuery, setKidQuery] = useState("")
  const [prospect, setProspect] = useState({
    family_name: "", kid_firstname: "", kid_lastname: "", kid_date_of_birth: "",
    g_firstname: "", g_lastname: "", g_email: "", g_phone: "",
  })
  const [p, setP] = useState({
    class_id: defaultClassId ?? "", location_id: "", desired_start_date: "", desired_days: {} as BookingDays,
    source: "", employer_partner: false, notes: "",
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const cls = ctx.classes.find((c) => c.id === p.class_id)

  const kids = useMemo(() => {
    const q = kidQuery.trim().toLowerCase()
    return ctx.kids.filter((k) => !q || k.name.toLowerCase().includes(q)).slice(0, 50)
  }, [ctx.kids, kidQuery])

  async function submit() {
    setSaving(true); setError(null)
    const guardian = prospect.g_firstname || prospect.g_lastname
      ? { firstname: prospect.g_firstname, lastname: prospect.g_lastname, email: prospect.g_email || null, phone_number: prospect.g_phone || null }
      : undefined
    const body = {
      ...(mode === MODES[0]
        ? { prospect: {
            family_name: prospect.family_name, kid_firstname: prospect.kid_firstname, kid_lastname: prospect.kid_lastname,
            kid_date_of_birth: prospect.kid_date_of_birth, guardian,
          } }
        : { kid_id: kidId || undefined }),
      class_id: p.class_id || null,
      location_id: p.location_id || null,
      desired_start_date: p.desired_start_date || null,
      desired_days: Object.values(p.desired_days).some((v) => v && v !== "none") ? p.desired_days : null,
      source: p.source || null,
      employer_partner: p.employer_partner,
      notes: p.notes || null,
    }
    const res = await fetch("/api/enrollment", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    setSaving(false)
    if (!res.ok) { setError(await errorOf(res, "Could not save the enquiry")); return }
    onCreated(await res.json())
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="New enquiry"
      sub="Adds the child to the enrollment pipeline"
      icon={<UserPlus size={16} />}
      width={720}
      footer={
        <>
          <MBtn variant="ghost" onClick={onClose}>Cancel</MBtn>
          <MBtn onClick={submit} disabled={saving}>{saving ? "Saving…" : "Add enquiry"}</MBtn>
        </>
      }
    >
      <div style={{ padding: "18px 22px" }}>
        <div style={{ marginBottom: 16 }}>
          <MSegmented options={MODES} value={mode} onChange={setMode} />
        </div>

        {mode === MODES[0] ? (
          <MSection idx="01" title="Family and child" desc="Saved as a prospect until the contract is signed">
            <MGrid>
              <MField label="Family name" required colSpan={2}>
                <MInput value={prospect.family_name} onChange={(e) => setProspect((x) => ({ ...x, family_name: e.target.value }))} placeholder="e.g. Meier" />
              </MField>
              <MField label="Child first name" required>
                <MInput value={prospect.kid_firstname} onChange={(e) => setProspect((x) => ({ ...x, kid_firstname: e.target.value }))} />
              </MField>
              <MField label="Child last name" required>
                <MInput value={prospect.kid_lastname} onChange={(e) => setProspect((x) => ({ ...x, kid_lastname: e.target.value }))} />
              </MField>
              <MField label="Date of birth" required hint="Or the expected date of birth">
                <MDateInput value={prospect.kid_date_of_birth} onChange={(v) => setProspect((x) => ({ ...x, kid_date_of_birth: v }))} />
              </MField>
              <div />
              <MField label="Guardian first name" optional>
                <MInput value={prospect.g_firstname} onChange={(e) => setProspect((x) => ({ ...x, g_firstname: e.target.value }))} />
              </MField>
              <MField label="Guardian last name" optional>
                <MInput value={prospect.g_lastname} onChange={(e) => setProspect((x) => ({ ...x, g_lastname: e.target.value }))} />
              </MField>
              <MField label="Guardian email" optional hint="Needed to email the contract later">
                <MInput type="email" value={prospect.g_email} onChange={(e) => setProspect((x) => ({ ...x, g_email: e.target.value }))} />
              </MField>
              <MField label="Guardian phone" optional>
                <MInput type="tel" value={prospect.g_phone} onChange={(e) => setProspect((x) => ({ ...x, g_phone: e.target.value }))} />
              </MField>
            </MGrid>
          </MSection>
        ) : (
          <MSection idx="01" title="Child">
            <MField label="Search">
              <MInput value={kidQuery} onChange={(e) => setKidQuery(e.target.value)} placeholder="Type a name…" />
            </MField>
            <div role="listbox" aria-label="Children" style={{ maxHeight: 180, overflowY: "auto", display: "grid", gap: 3, marginTop: 8 }}>
              {kids.length === 0 && <span style={{ fontSize: 12.5, color: "var(--kh-ink-400)" }}>No children match.</span>}
              {kids.map((k) => (
                <button
                  key={k.id}
                  type="button"
                  role="option"
                  aria-selected={kidId === k.id}
                  onClick={() => setKidId(k.id)}
                  style={{
                    display: "flex", justifyContent: "space-between", padding: "7px 10px", borderRadius: 8, border: "none", cursor: "pointer", textAlign: "left",
                    background: kidId === k.id ? "var(--kh-peach-bg)" : "var(--kh-surface)", outline: kidId === k.id ? "2px solid var(--kh-peach)" : "none",
                  }}
                >
                  <span style={{ fontSize: 12.5, fontWeight: 500 }}>{k.name}</span>
                  <span style={{ fontSize: 11, color: "var(--kh-ink-400)", fontFamily: "var(--kh-font-mono)" }}>{formatDate(k.date_of_birth)}</span>
                </button>
              ))}
            </div>
          </MSection>
        )}

        <MSection idx="02" title="Wishes">
          <MGrid>
            <MField label="Class" optional>
              <MSelect value={p.class_id} onChange={(e) => setP((x) => ({ ...x, class_id: e.target.value }))}>
                <option value="">Any class</option>
                {ctx.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </MSelect>
            </MField>
            <MField label="Location" optional>
              <MSelect value={p.location_id} onChange={(e) => setP((x) => ({ ...x, location_id: e.target.value }))}>
                <option value="">Any location</option>
                {ctx.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </MSelect>
            </MField>
            <MField label="Desired start" optional>
              <MDateInput value={p.desired_start_date} onChange={(v) => setP((x) => ({ ...x, desired_start_date: v }))} />
            </MField>
            <MField label="Source" optional>
              <MSelect value={p.source} onChange={(e) => setP((x) => ({ ...x, source: e.target.value }))}>
                <option value="">—</option>
                {ENQUIRY_SOURCES.map((s) => <option key={s} value={s}>{SOURCE_LABELS[s]}</option>)}
              </MSelect>
            </MField>
            <MField label={`Desired days · ${carePercentage(p.desired_days, ctx.units)}% care`} colSpan={2}>
              <DaysEditor value={p.desired_days} weekdays={cls?.weekdays} onChange={(d) => setP((x) => ({ ...x, desired_days: d }))} />
            </MField>
          </MGrid>
          <div style={{ marginTop: 12 }}>
            <MToggle on={p.employer_partner} title="Partner employer" desc="A parent works for a partner employer" onChange={(v) => setP((x) => ({ ...x, employer_partner: v }))} />
          </div>
          <p style={{ fontSize: 11, color: "var(--kh-ink-400)", marginTop: 8 }}>
            “Sibling enrolled” is set automatically when a brother or sister in the same family is enrolled.
          </p>
          <div style={{ marginTop: 8 }}>
            <MField label="Notes" optional>
              <textarea className="kh-input" rows={3} value={p.notes} onChange={(e) => setP((x) => ({ ...x, notes: e.target.value }))} placeholder="No health details" />
            </MField>
          </div>
        </MSection>
        {error && <p role="alert" style={{ color: "#C0392B", fontSize: 12.5 }}>{error}</p>}
      </div>
    </Modal>
  )
}
