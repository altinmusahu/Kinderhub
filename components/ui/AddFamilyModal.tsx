"use client"

import { useState, useTransition, useEffect, useRef } from "react"
import type { ReactNode } from "react"
import { useRouter } from "next/navigation"
import { Modal, MField, MInput, MDateInput, MSelect, MSegmented, MGrid, MBtn } from "./Modal"
import { formatAgeLong, formatDate, formatFileSize, initials } from "./helper"
import { ageFit, ageInMonthsAt, enrollmentReferenceDate, formatAgeRange, isOutOfRange, type AgeFit } from "@/lib/age-range"
import { AHV_HELPER_TEXT, isAhvNumber } from "@/lib/identifiers"
import { kidDateOfBirthSchema, kidDateOfBirthWarnings } from "@/app/api/modules/kids/kids.validation"

// ── Types ──────────────────────────────────────────────────────────────────
type Guardian = {
  uid: number
  firstname: string; lastname: string; phone_number: string; address: string
  pick_up: boolean; personal_number: string; date_of_birth: string
  email: string; work_phone_number: string
  has_legal_custody: boolean
}
type Kid = {
  uid: number
  firstname: string; lastname: string; date_of_birth: string; gender: string; personal_number: string

  class_id: string; waitlist: boolean
  override_age: boolean; override_reason: string
}
type ClassOption = {
  id: string; name: string; capacity: number; enrolled: number
  min_age_months: number | null; max_age_months: number | null; starts_at: string | null
  can_enroll: boolean; lead_name?: string | null; location_name?: string | null
}

// Age fit of a child for a class, at the date the class checks (class start if in the future, else today).
function classAgeFit(dob: string, cls: ClassOption): { fit: AgeFit; refDate: string; ageMonths: number | null } {
  const refDate = enrollmentReferenceDate(cls.starts_at)
  const ageMonths = /^\d{4}-\d{2}-\d{2}$/.test(dob) ? ageInMonthsAt(dob, refDate) : null
  return { fit: ageFit(ageMonths, cls), refDate, ageMonths }
}
function needsAgeOverride(fit: AgeFit) {
  return isOutOfRange(fit) || fit === "unknown_age"
}

// "Family situation" isn't stored: it alone decides whether custody applies. Custody input is
// kept while the user flips between situations, but only saved under a custody situation.
// What gets saved is each guardian's has_legal_custody flag, plus the custody notes and file.
const SITUATIONS = ["Together", "Separated / divorced", "Single parent", "Other guardian"]
const CUSTODY_SITUATIONS = new Set(["Separated / divorced", "Other guardian"])

let uidSeq = 0
const nextUid = () => ++uidSeq

const emptyGuardian = (): Guardian => ({
  uid: nextUid(),
  firstname: "", lastname: "", phone_number: "", address: "", pick_up: false, personal_number: "", date_of_birth: "",
  email: "", work_phone_number: "", has_legal_custody: false,
})
const emptyKid = (): Kid => ({
  uid: nextUid(),
  firstname: "", lastname: "", date_of_birth: "", gender: "", personal_number: "",
  class_id: "", waitlist: false,
  override_age: false, override_reason: "",
})
const emptyFamily = () => ({ name: "", status: "Active", plan: "Full-time", situation: "Together" })

// ── Helpers ────────────────────────────────────────────────────────────────
function fileExt(name: string) {
  const ext = name.split(".").pop()
  return ext && ext !== name ? ext.slice(0, 4).toUpperCase() : "FILE"
}

// ── Small presentational pieces ────────────────────────────────────────────
function Avatar({ text, tone }: { text: string; tone: "peach" | "sage" | "rose" }) {
  const tones = {
    peach: { bg: "#FEF0E8", fg: "#B24420" },
    sage:  { bg: "#EDF5EA", fg: "#5E7E4C" },
    rose:  { bg: "#FBEAEC", fg: "#B04A5A" },
  }[tone]
  return (
    <span style={{
      width: 24, height: 24, minWidth: 24, borderRadius: 7, background: tones.bg, color: tones.fg,
      display: "inline-flex", alignItems: "center", justifyContent: "center",
      fontSize: 10, fontWeight: 700, letterSpacing: ".02em",
    }}>{text}</span>
  )
}

function ColumnHeader({ title, count, hint }: { title: string; count: number; hint: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, padding: "0 2px" }}>
      <span style={{ fontSize: 13, fontWeight: 600, color: "var(--kh-ink-900)" }}>{title}</span>
      <span style={{ fontSize: 10.5, fontFamily: "var(--kh-font-mono)", color: "var(--kh-ink-500)", background: "var(--kh-ink-100)", borderRadius: 99, padding: "1px 7px" }}>{count}</span>
      <span style={{ marginLeft: "auto", fontSize: 11, color: "var(--kh-ink-400)" }}>{hint}</span>
    </div>
  )
}

function Card({ highlight, children }: { highlight?: boolean; children: ReactNode }) {
  return (
    <div style={{
      border: `1px solid ${highlight ? "#F0C4A8" : "var(--kh-border)"}`,
      borderRadius: 13, padding: "12px 14px 14px", marginBottom: 10,
      background: highlight ? "linear-gradient(180deg,#FEF0E8,var(--kh-surface) 55%)" : "var(--kh-surface)",
    }}>{children}</div>
  )
}

function CardHeader({ avatar, name, meta, badge, onRemove }: {
  avatar: ReactNode; name: string; meta?: string; badge?: ReactNode; onRemove?: () => void
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 11 }}>
      {avatar}
      <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--kh-ink-900)" }}>{name}</span>
      {meta && <span style={{ fontSize: 11.5, color: "var(--kh-ink-400)" }}>· {meta}</span>}
      {badge}
      {onRemove && (
        <button type="button" onClick={onRemove}
          style={{ marginLeft: "auto", fontSize: 11.5, color: "var(--kh-ink-400)", background: "none", border: "none", cursor: "pointer", fontFamily: "inherit" }}>
          ✕ Remove
        </button>
      )}
    </div>
  )
}

/** Checkbox-style tile used for a guardian's permissions (pickup, custody). */
function FlagChip({ on, label, onText, offText, onClick }: {
  on: boolean; label: string; onText: string; offText: string; onClick: () => void
}) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      style={{
        display: "flex", alignItems: "flex-start", gap: 7, padding: "7px 9px", borderRadius: 9, textAlign: "left",
        border: `1px solid ${on ? "#A6C497" : "var(--kh-border)"}`,
        background: on ? "#EDF5EA" : "var(--kh-bg)", cursor: "pointer", fontFamily: "inherit",
        transition: "all 120ms",
      }}>
      <span style={{
        width: 14, height: 14, minWidth: 14, marginTop: 1, borderRadius: 4,
        border: `1.5px solid ${on ? "#7FA06A" : "var(--kh-ink-300)"}`, background: on ? "#7FA06A" : "transparent",
        color: "#fff", fontSize: 9, display: "flex", alignItems: "center", justifyContent: "center",
      }}>{on ? "✓" : ""}</span>
      <span style={{ lineHeight: 1.25 }}>
        <span style={{ display: "block", fontSize: 12, fontWeight: 600, color: on ? "#4E6B3E" : "var(--kh-ink-800)" }}>{label}</span>
        <span style={{ display: "block", fontSize: 11, color: on ? "#5E7E4C" : "var(--kh-ink-400)" }}>{on ? onText : offText}</span>
      </span>
    </button>
  )
}

function AddRowButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick}
      style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: 10, border: "1px dashed var(--kh-border)", borderRadius: 11, color: "var(--kh-ink-600)", fontSize: 12.5, fontWeight: 500, background: "var(--kh-ink-50)", width: "100%", cursor: "pointer", fontFamily: "inherit" }}>
      {children}
    </button>
  )
}

// ── Main component ─────────────────────────────────────────────────────────
export default function AddFamilyModal({ triggerLabel = "+ Add family" }: { triggerLabel?: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [saving, startSave] = useTransition()
  const [error, setError] = useState("")

  const [family, setFamily] = useState(emptyFamily)
  const [guardians, setGuardians] = useState<Guardian[]>(() => [emptyGuardian()])
  const [kids, setKids] = useState<Kid[]>(() => [emptyKid()])
  const [custodyFile, setCustodyFile] = useState<File | null>(null)
  const [custodyNotes, setCustodyNotes] = useState("")
  const fileInput = useRef<HTMLInputElement>(null)

  const [classes, setClasses] = useState<ClassOption[]>([])
  const [classesLoaded, setClassesLoaded] = useState(false)

  // Classes are needed by every child card, so load them as soon as the modal opens.
  useEffect(() => {
    if (!open || classesLoaded) return
    fetch("/api/classes/with-enrollment")
      .then(r => r.json())
      .then(d => setClasses(Array.isArray(d) ? d : []))
      .catch(() => setClasses([]))
      .finally(() => setClassesLoaded(true))
  }, [open, classesLoaded])

  function close() {
    setOpen(false); setError("")
    setFamily(emptyFamily())
    setGuardians([emptyGuardian()])
    setKids([emptyKid()])
    setCustodyFile(null); setCustodyNotes("")
    setClasses([]); setClassesLoaded(false)
  }

  function setG<K extends keyof Guardian>(uid: number, k: K, v: Guardian[K]) {
    setGuardians(gs => gs.map(g => g.uid === uid ? { ...g, [k]: v } : g))
  }
  function setK<K extends keyof Kid>(uid: number, k: K, v: Kid[K]) {
    setKids(ks => ks.map(kid => kid.uid === uid ? { ...kid, [k]: v } : kid))
  }

  // Choosing a class that's already full switches the child to the waitlist automatically.
  function pickClass(uid: number, classId: string) {
    const cls = classes.find(c => c.id === classId)
    const isFull = cls ? cls.enrolled >= cls.capacity : false
    setKids(ks => ks.map(k => k.uid === uid ? { ...k, class_id: classId, waitlist: isFull, override_age: false, override_reason: "" } : k))
  }

  // ── Custody: the arrangement dropdown and the guardians' Custody chips are two views of the same flags ──
  const custodyIdx = guardians.map((g, i) => g.has_legal_custody ? i : -1).filter(i => i >= 0)
  const arrangement =
    custodyIdx.length === 0 ? "" :
    custodyIdx.length === 1 ? `sole:${guardians[custodyIdx[0]].uid}` :
    custodyIdx.length === guardians.length ? "joint" : "custom"

  function setArrangement(v: string) {
    setGuardians(gs => gs.map(g => ({ ...g, has_legal_custody: v === "joint" || v === `sole:${g.uid}` })))
  }

  const showCustody = CUSTODY_SITUATIONS.has(family.situation)
  // The custody flag that actually applies: ignored unless the situation calls for custody.
  const hasCustody = (g: Guardian) => showCustody && g.has_legal_custody
  const activeCustodyFile = showCustody ? custodyFile : null
  const guardianName = (g: Guardian, i: number) => (g.firstname || g.lastname) ? `${g.firstname} ${g.lastname}`.trim() : `Guardian ${i + 1}`

  const namedGuardians = guardians.filter(g => g.firstname.trim())
  const namedKids = kids.filter(k => k.firstname.trim())

  function validate(): string | null {
    if (!family.name.trim()) return "Give the family a name."
    if (namedGuardians.length === 0) return "Add at least one parent or guardian."
    if (namedKids.length === 0) return "Add at least one child."
    for (const g of namedGuardians) {
      if (!g.lastname.trim() || !g.phone_number.trim() || !g.date_of_birth)
        return `Fill in the required fields for ${g.firstname}: last name, phone and date of birth.`
      if (isAhvNumber(g.personal_number))
        return `Remove the AHV/AVS number from ${g.firstname}'s external reference — it can't be stored for parents.`
      if (g.personal_number.trim().length > 50)
        return `${g.firstname}'s external reference must be 50 characters or fewer.`
    }
    for (const k of namedKids) {
      if (!k.lastname.trim() || !k.date_of_birth) return `Fill in the last name and date of birth for ${k.firstname}.`
      const dob = kidDateOfBirthSchema.safeParse(k.date_of_birth)
      if (!dob.success) return `${k.firstname}: ${dob.error.issues[0]?.message ?? "invalid date of birth"}.`
      const cls = classes.find(c => c.id === k.class_id)
      if (cls && !k.waitlist) {
        if (!cls.can_enroll) return `You can't enroll children in ${cls.name}. Put ${k.firstname} on its waitlist or pick another class.`
        if (cls.enrolled >= cls.capacity) return `${cls.name} is full. Put ${k.firstname} on its waitlist instead.`
        if (needsAgeOverride(classAgeFit(k.date_of_birth, cls).fit)) {
          if (!k.override_age) return `${k.firstname} is outside the age range of ${cls.name}. Choose another class, or tick "Override age range" and give a reason.`
          if (k.override_reason.trim().length < 5) return `Give a reason (at least 5 characters) for overriding the age range for ${k.firstname}.`
        }
      }
    }
    if (activeCustodyFile && !namedGuardians.some(hasCustody))
      return "Choose who has custody before attaching the custody document."
    return null
  }

  function handleSubmit() {
    const problem = validate()
    if (problem) { setError(problem); return }
    setError("")

    startSave(async () => {
      // 1. Family
      const famRes = await fetch("/api/families", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: family.name.trim(), status: family.status, plan: family.plan, balance: 0 }),
      })
      if (!famRes.ok) { setError("Failed to create family."); return }
      const fam = await famRes.json()

      // 2. Guardians
      const custodianIds: string[] = []
      for (const g of namedGuardians) {
        const res = await fetch("/api/parents", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            family_id: fam.id, firstname: g.firstname.trim(), lastname: g.lastname.trim(),
            phone_number: g.phone_number, personal_number: g.personal_number.trim() || null,
            date_of_birth: g.date_of_birth, address: g.address,
            pick_up: g.pick_up, is_active: true,
            email: g.email || null, work_phone_number: g.work_phone_number || null,
            has_legal_custody: hasCustody(g),
            custody_notes: hasCustody(g) ? (custodyNotes.trim() || null) : null,
          }),
        })
        if (!res.ok) { setError(`Family created, but adding ${g.firstname} failed. Finish from the family page.`); return }
        const created = await res.json()
        if (hasCustody(g)) custodianIds.push(created.id)
      }

      // 3. Custody document: upload once, on the first custodian. It covers the whole
      //    arrangement, so every custodian's "file needed" warning is cleared.
      if (activeCustodyFile && custodianIds.length > 0) {
        const fd = new FormData()
        fd.append("file", activeCustodyFile)
        fd.append("parent_id", custodianIds[0])
        fd.append("family_id", fam.id)
        const docRes = await fetch("/api/documents", { method: "POST", body: fd })
        if (!docRes.ok) { setError("Family created, but the custody document failed to upload. Add it from the family page."); return }

        for (const id of custodianIds) {
          const flagRes = await fetch(`/api/parents/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ has_legal_custody_file_uploaded: true }),
          })
          if (!flagRes.ok) { setError("Custody document uploaded, but couldn't be confirmed. Check the family page."); return }
        }
      }

      // 4. Children, then enroll each one or add them to a waitlist
      for (const k of namedKids) {
        const kidRes = await fetch("/api/kids", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            family_id: fam.id, firstname: k.firstname.trim(), lastname: k.lastname.trim(),
            date_of_birth: k.date_of_birth, gender: k.gender || "Other",
            personal_number: k.personal_number || null,
          }),
        })
        if (!kidRes.ok) { setError(`Family created, but adding ${k.firstname} failed. Finish from the family page.`); return }
        const createdKid = await kidRes.json()

        if (!k.class_id) continue
        if (k.waitlist) {
          const wRes = await fetch(`/api/waitlist/${k.class_id}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ kid_id: createdKid.id }),
          })
          if (!wRes.ok) { setError(`Failed to add ${k.firstname} to the waitlist.`); return }
        } else {
          const eRes = await fetch(`/api/kids/${k.class_id}/kids/${createdKid.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(k.override_age
              ? { override_age_range: true, override_reason: k.override_reason.trim() }
              : {}),
          })
          if (!eRes.ok) {
            const j = await eRes.json().catch(() => ({}))
            const why = j.code === "CLASS_FULL"
              ? "the class filled up in the meantime — add them to its waitlist from the class page"
              : (j.error ?? "please try again from the class page")
            setError(`Family created, but ${k.firstname} wasn't enrolled: ${why}.`)
            return
          }
        }
      }

      close()
      router.refresh()
    })
  }

  // Ctrl/⌘ + Enter creates the family from anywhere in the form.
  const submitRef = useRef(handleSubmit)
  useEffect(() => { submitRef.current = handleSubmit })
  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submitRef.current() }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open])

  // ── Footer ───────────────────────────────────────────────────────────────
  const custodianCount = namedGuardians.filter(hasCustody).length
  const dot = <span style={{ color: "var(--kh-ink-300)" }}>·</span>
  const footerLeft = error ? (
    <span role="alert" style={{ fontSize: 12, color: "#B24420", fontWeight: 500 }}>⚠ {error}</span>
  ) : (
    <span style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, color: "var(--kh-ink-500)", minWidth: 0, flexWrap: "wrap" }}>
      <strong style={{ color: "var(--kh-ink-900)", fontWeight: 600 }}>{family.name.trim() || "New family"}</strong>
      {dot}<span>{namedGuardians.length} guardian{namedGuardians.length !== 1 ? "s" : ""}</span>
      {dot}<span>{namedKids.length} {namedKids.length === 1 ? "child" : "children"}</span>
      {activeCustodyFile && <>{dot}<span style={{ color: "#8A6A14", fontWeight: 500 }}>Custody document attached</span></>}
      {!activeCustodyFile && custodianCount > 0 && <>{dot}<span style={{ color: "#B0631A", fontWeight: 500 }}>Custody file needed</span></>}
    </span>
  )
  const footer = (
    <>
      <MBtn variant="ghost" onClick={close}>Cancel</MBtn>
      <MBtn variant="accent" disabled={saving} onClick={handleSubmit}>
        {saving ? "Creating…" : <>Create family <kbd style={{ fontFamily: "var(--kh-font-mono)", fontSize: 10, padding: "1px 5px", borderRadius: 4, background: "rgba(255,255,255,.22)" }}>Ctrl ↵</kbd></>}
      </MBtn>
    </>
  )

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <>
      <button className="kh-btn kh-btn--primary" onClick={() => setOpen(true)}>{triggerLabel}</button>

      <Modal
        open={open}
        onClose={close}
        title="Add a family"
        sub="Parents and children on one screen. Add as many of each as you need."
        icon="👨‍👩‍👧"
        iconBg="#FEF0E8"
        iconColor="#B24420"
        width={1060}
        footer={footer}
        footerLeft={footerLeft}
      >
        <div style={{ padding: "18px 22px 8px", display: "flex", flexDirection: "column", gap: 14 }}>

          {/* ── Family basics ─────────────────────────────────────────── */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16, alignItems: "start" }}>
            <div style={{ display: "grid", gridTemplateColumns: "1.6fr 1fr 1fr", gap: 10 }}>
              <MField label="Family name" required hint="Shown on lists and invoices">
                <MInput value={family.name} onChange={e => setFamily(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Castellanos" autoFocus />
              </MField>
              <MField label="Status">
                <MSelect value={family.status} onChange={e => setFamily(f => ({ ...f, status: e.target.value }))}>
                  <option>Active</option><option>Waitlist</option>
                </MSelect>
              </MField>
              <MField label="Plan">
                <MSelect value={family.plan} onChange={e => setFamily(f => ({ ...f, plan: e.target.value }))}>
                  <option>Full-time</option><option>Part-time · MWF</option><option>Part-time · TTh</option>
                </MSelect>
              </MField>
            </div>
            <MField label="Family situation" hint="Separated or other guardian opens the custody settings">
              <MSegmented options={SITUATIONS} value={family.situation} onChange={v => setFamily(f => ({ ...f, situation: v }))} />
            </MField>
          </div>

          {/* ── Custody ───────────────────────────────────────────────── */}
          {showCustody && (
            <div style={{ border: "1px solid #F1DDA6", background: "#FDF8EA", borderRadius: 13, padding: "12px 14px 14px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 11 }}>
                <span style={{ width: 22, height: 22, borderRadius: 6, background: "#F7E7B8", color: "#8A6A14", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 12 }}>§</span>
                <span style={{ fontSize: 13, fontWeight: 600, color: "var(--kh-ink-900)" }}>Custody</span>
                <span style={{ marginLeft: "auto", fontSize: 11, color: "var(--kh-ink-400)" }}>Saved on the guardians who hold custody</span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12, alignItems: "start" }}>
                <MField label="Custody arrangement" required hint="Staff see a custody badge at drop-off and pickup">
                  <MSelect value={arrangement} onChange={e => setArrangement(e.target.value)}>
                    <option value="">Select arrangement</option>
                    {guardians.length > 1 && <option value="joint">Joint custody: all guardians</option>}
                    {guardians.map((g, i) => (
                      <option key={g.uid} value={`sole:${g.uid}`}>Sole custody: {guardianName(g, i)}</option>
                    ))}
                    {arrangement === "custom" && <option value="custom" disabled>Custom (set on each guardian)</option>}
                  </MSelect>
                </MField>

                <MField label="Custody document" optional hint="Court order or signed agreement, as a PDF or photo">
                  <input ref={fileInput} type="file" accept=".pdf,image/*" hidden
                    onChange={e => { setCustodyFile(e.target.files?.[0] ?? null); e.target.value = "" }} />
                  {custodyFile ? (
                    <div style={{ display: "flex", alignItems: "center", gap: 9, padding: "6px 9px", border: "1px solid var(--kh-border)", borderRadius: 9, background: "var(--kh-surface)" }}>
                      <span style={{ fontSize: 9, fontWeight: 700, fontFamily: "var(--kh-font-mono)", padding: "5px 4px", borderRadius: 5, background: "#FBEAEC", color: "#B04A5A" }}>{fileExt(custodyFile.name)}</span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--kh-ink-900)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{custodyFile.name}</span>
                        <span style={{ display: "block", fontSize: 10.5, color: "var(--kh-ink-400)" }}>{formatFileSize(custodyFile.size)} · uploads on create</span>
                      </span>
                      <button type="button" aria-label="Remove document" onClick={() => setCustodyFile(null)}
                        style={{ border: "none", background: "none", color: "var(--kh-ink-400)", cursor: "pointer", fontSize: 12 }}>✕</button>
                    </div>
                  ) : (
                    <button type="button" onClick={() => fileInput.current?.click()}
                      style={{ padding: "9px 11px", border: "1px dashed #E2C77A", borderRadius: 9, background: "var(--kh-surface)", color: "#8A6A14", fontSize: 12.5, fontWeight: 500, cursor: "pointer", fontFamily: "inherit", textAlign: "left" }}>
                      ↑ Attach custody document
                    </button>
                  )}
                </MField>

                <MField label="Custody notes" optional hint="e.g. court order reference, schedule">
                  <MInput value={custodyNotes} onChange={e => setCustodyNotes(e.target.value)} placeholder="Notes for staff" />
                </MField>
              </div>
              {custodyIdx.length > 0 && !custodyFile && (
                <div style={{ marginTop: 10, fontSize: 11.5, color: "#B0631A" }}>⚠ Without a document, this family shows a “custody file needed” warning until one is uploaded.</div>
              )}
            </div>
          )}

          {/* ── Guardians | Children ──────────────────────────────────── */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(400px, 1fr))", gap: 16, alignItems: "start" }}>

            {/* Guardians */}
            <div>
              <ColumnHeader title="Parents & guardians" count={namedGuardians.length} hint="At least one required" />
              {guardians.map((g, i) => (
                <Card key={g.uid} highlight={i === 0}>
                  <CardHeader
                    avatar={<Avatar text={initials(g.firstname, g.lastname) || "?"} tone={i === 0 ? "peach" : "sage"} />}
                    name={guardianName(g, i)}
                    badge={i === 0 ? <span className="kh-status-badge" style={{ background: "#FEF0E8", color: "#B24420" }}>Primary contact</span> : undefined}
                    onRemove={guardians.length > 1 ? () => setGuardians(gs => gs.filter(x => x.uid !== g.uid)) : undefined}
                  />
                  <MGrid cols={3}>
                    <MField label="First name" required><MInput value={g.firstname} onChange={e => setG(g.uid, "firstname", e.target.value)} /></MField>
                    <MField label="Last name" required><MInput value={g.lastname} onChange={e => setG(g.uid, "lastname", e.target.value)} /></MField>
                    <MField label="Date of birth" required><MDateInput value={g.date_of_birth} onChange={v => setG(g.uid, "date_of_birth", v)} /></MField>
                    <MField label="Phone" required><MInput value={g.phone_number} onChange={e => setG(g.uid, "phone_number", e.target.value)} placeholder="(415) 555-0000" /></MField>
                    <MField label="External reference" optional hint={AHV_HELPER_TEXT}><MInput value={g.personal_number} maxLength={50} onChange={e => setG(g.uid, "personal_number", e.target.value)} /></MField>
                    <MField label="Work phone"><MInput value={g.work_phone_number} onChange={e => setG(g.uid, "work_phone_number", e.target.value)} /></MField>
                    <MField label="Email"><MInput type="email" value={g.email} onChange={e => setG(g.uid, "email", e.target.value)} placeholder="name@example.com" /></MField>
                    <MField label="Address" colSpan={2}><MInput value={g.address} onChange={e => setG(g.uid, "address", e.target.value)} placeholder="Street, city" /></MField>
                  </MGrid>
                  <div style={{ display: "grid", gridTemplateColumns: showCustody ? "1fr 1fr" : "1fr", gap: 8, marginTop: 11 }}>
                    <FlagChip on={g.pick_up} label="Pickup" onText="Authorized" offText="Not authorized" onClick={() => setG(g.uid, "pick_up", !g.pick_up)} />
                    {showCustody && <FlagChip on={g.has_legal_custody} label="Custody" onText="Has legal custody" offText="No custody" onClick={() => setG(g.uid, "has_legal_custody", !g.has_legal_custody)} />}
                  </div>
                </Card>
              ))}
              <AddRowButton onClick={() => setGuardians(gs => [...gs, emptyGuardian()])}>+ Add parent or guardian</AddRowButton>
            </div>

            {/* Children */}
            <div>
              <ColumnHeader title="Children" count={namedKids.length} hint="At least one required" />
              {kids.map((k, i) => {
                const cls = classes.find(c => c.id === k.class_id)
                const isFull = cls ? cls.enrolled >= cls.capacity : false
                const age = formatAgeLong(k.date_of_birth)
                return (
                  <Card key={k.uid}>
                    <CardHeader
                      avatar={<Avatar text={initials(k.firstname, k.lastname) || "?"} tone="rose" />}
                      name={(k.firstname || k.lastname) ? `${k.firstname} ${k.lastname}`.trim() : `Child ${i + 1}`}
                      meta={age || undefined}
                      onRemove={kids.length > 1 ? () => setKids(ks => ks.filter(x => x.uid !== k.uid)) : undefined}
                    />
                    <MGrid cols={3}>
                      <MField label="First name" required><MInput value={k.firstname} onChange={e => setK(k.uid, "firstname", e.target.value)} /></MField>
                      <MField label="Last name" required><MInput value={k.lastname} onChange={e => setK(k.uid, "lastname", e.target.value)} /></MField>
                      <MField label="Date of birth" required><MDateInput value={k.date_of_birth} onChange={v => setK(k.uid, "date_of_birth", v)} /></MField>
                      <MField label="Gender">
                        <MSelect value={k.gender} onChange={e => setK(k.uid, "gender", e.target.value)}>
                          <option value="">Select</option><option>Boy</option><option>Girl</option><option>Other</option>
                        </MSelect>
                      </MField>
                      <MField label="Class" colSpan={2}>
                        <MSelect value={k.class_id} onChange={e => pickClass(k.uid, e.target.value)} disabled={!classesLoaded}>
                          <option value="">{classesLoaded ? (classes.length ? "No class yet" : "No classes available") : "Loading classes…"}</option>
                          {classes.map(c => {
                            const spots = c.capacity - c.enrolled
                            return (
                              <option key={c.id} value={c.id}>
                                {c.name}{c.min_age_months != null ? ` · ${formatAgeRange(c)}` : ""}{spots <= 0 ? " · FULL" : ` · ${spots} spot${spots !== 1 ? "s" : ""}`}
                              </option>
                            )
                          })}
                        </MSelect>
                      </MField>
                    </MGrid>

                    {cls && (
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8, fontSize: 11.5, color: "var(--kh-ink-500)" }}>
                        <span style={{ fontFamily: "var(--kh-font-mono)", color: isFull ? "#D2592F" : "var(--kh-ink-400)" }}>
                          {cls.enrolled}/{cls.capacity}{isFull ? " · full" : ""}
                        </span>
                        {cls.lead_name && <span>· Lead: {cls.lead_name}</span>}
                        <button type="button" onClick={() => setK(k.uid, "waitlist", !k.waitlist)} aria-pressed={k.waitlist}
                          style={{
                            marginLeft: "auto", fontSize: 11, fontWeight: 600, padding: "3px 9px", borderRadius: 99, cursor: "pointer", fontFamily: "inherit",
                            border: `1px solid ${k.waitlist ? "#F7CC7A" : "#A6C497"}`,
                            background: k.waitlist ? "#FDF6E3" : "#EDF5EA",
                            color: k.waitlist ? "#C88F1A" : "#5E7E4C",
                          }}
                          title="Click to switch between enrolling and waitlisting">
                          {k.waitlist ? "Waitlist ⇄" : "Enroll ⇄"}
                        </button>
                      </div>
                    )}

                    {kidDateOfBirthWarnings(k.date_of_birth).map(w => (
                      <div key={w} role="status" style={{ marginTop: 6, fontSize: 11.5, color: "#B07A1A" }}>⚠ {w}</div>
                    ))}

                    {cls && !k.waitlist && (() => {
                      const { fit, refDate } = classAgeFit(k.date_of_birth, cls)
                      if (!needsAgeOverride(fit) || !k.date_of_birth) return null
                      return (
                        <div style={{ marginTop: 8, padding: "9px 11px", borderRadius: 9, background: "#FDF6E3", border: "1px solid #F7CC7A", fontSize: 12, color: "#8A6200", display: "flex", flexDirection: "column", gap: 7 }}>
                          <span>
                            ⚠ {k.firstname || "This child"} is {fit === "too_young" ? "younger" : "older"} than {cls.name}&apos;s age range ({formatAgeRange(cls)}) on {formatDate(refDate)}.
                          </span>
                          {cls.can_enroll ? (
                            <>
                              <label style={{ display: "flex", alignItems: "center", gap: 7, cursor: "pointer", fontWeight: 500 }}>
                                <input type="checkbox" checked={k.override_age} onChange={e => setK(k.uid, "override_age", e.target.checked)} />
                                Override age range
                              </label>
                              {k.override_age && (
                                <MField label="Reason" required hint="Stored with the enrollment for audit.">
                                  <MInput value={k.override_reason} maxLength={500} onChange={e => setK(k.uid, "override_reason", e.target.value)} placeholder="Why this child should join this class" />
                                </MField>
                              )}
                            </>
                          ) : (
                            <span>Pick another class or use the waitlist — overriding needs edit access to this class.</span>
                          )}
                        </div>
                      )
                    })()}

                    <div style={{ marginTop: 10, fontSize: 11.5, color: "var(--kh-ink-400)" }}>
                      Allergies, medication and medical notes go on the child&apos;s Health tab once the family is saved.
                    </div>
                  </Card>
                )
              })}
              <AddRowButton onClick={() => setKids(ks => [...ks, emptyKid()])}>+ Add another child</AddRowButton>
            </div>
          </div>

        </div>
      </Modal>
    </>
  )
}
