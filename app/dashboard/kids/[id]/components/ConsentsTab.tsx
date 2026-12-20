"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { FileText, Link2, Pencil } from "lucide-react"
import type { ConsentProfile } from "@/app/api/modules/kid_consents/kid_consents.types"
import { consentState, currentPurposes, LANGUAGES, PURPOSE_LABELS, type ConsentLanguage, type Purpose } from "@/lib/consent"
import { ConsentBadge } from "@/components/consent/Badges"
import { useConsentFields } from "@/components/consent/ConsentFields"
import { Modal } from "@/components/ui/Modal"
import { formatDate } from "@/components/ui/helper"
import { PdfDownload } from "@/app/components/PdfDownload"

type Form = { id: string; category: string; file_url: string | null; created_at: string }
type Action = "link" | "paper" | Purpose
const failure = (e: unknown) => e instanceof Error ? e.message : "Could not save. Please try again."

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...options })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? "Request failed")
  return data
}

function ConsentDialog({ action, profile, url, forms, close, saved }: {
  action: Action; profile: ConsentProfile; url: string; forms: Form[]; close: () => void; saved: () => void
}) {
  const [parent, setParent] = useState("")
  const [file, setFile] = useState<File | null>(null)
  const [documentId, setDocumentId] = useState("")
  const [revision, setRevision] = useState(typeof action === "object" ? action : null)
  const [copyMessage, setCopyMessage] = useState("")
  const [link, setLink] = useState<{ path: string; expiresAt: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const { fields, language, decisions } = useConsentFields(currentPurposes(profile.catalog))
  const title = revision ? "Revise " + PURPOSE_LABELS[revision.key] : action === "link" ? "Create guardian link" : "Record a paper form"

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError("")
    try {
      let attachment = documentId || null
      if (action === "paper" && file && !attachment) {
        const form = new FormData()
        form.set("category", "consent")
        form.set("file", file)
        const uploaded = await request<Form>(url + "/documents", { method: "POST", body: form })
        attachment = uploaded.id
        setDocumentId(uploaded.id)
        setFile(null)
      }
      const payload = revision ?? (action === "link" ? { action, parent_id: parent } :
        { action, parent_id: parent, language, decisions, document_id: attachment })
      const data = await request<{ path: string; expiresAt: string }>(revision ? "/api/consents/purposes" : url + "/consents", {
        method: revision ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      })
      if (action === "link") setLink(data)
      else saved()
    } catch (e) { setError(failure(e)) }
    finally { setBusy(false) }
  }

  return (
    <Modal open onClose={() => { if (!busy) close() }} title={title} width={620}>
      {link ? <div className="grid gap-3 text-sm">
        <p>Send this single-use link privately to {profile.guardians.find(g => g.id === parent)?.name}. It expires on {formatDate(link.expiresAt)} at {new Date(link.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.</p>
        <input className="kh-input" aria-label="Guardian link" readOnly onFocus={e => e.target.select()} value={window.location.origin + link.path} />
        <div className="flex flex-wrap justify-end gap-2">
          <button className="kh-btn" onClick={async () => {
            try {
              await navigator.clipboard.writeText(window.location.origin + link.path)
              setCopyMessage("Link copied.")
            } catch { setCopyMessage("Select the link above to copy it manually.") }
          }}>Copy link</button>
          <button className="kh-btn kh-btn--primary" onClick={close}>Done</button>
        </div>
        {copyMessage && <p role="status">{copyMessage}</p>}
      </div> :
        <form onSubmit={submit} className="grid gap-4 text-sm">
          {revision ? <>
            <p className="rounded-lg bg-amber-50 p-3 text-amber-950">This publishes version {revision.version + 1} for the whole Kita. Existing grants for this purpose will need renewal in every language.</p>
            {Object.entries(LANGUAGES).map(([key, label]) => (
              <label key={key}>{label}
                <textarea className="kh-input mt-1" required maxLength={1500} rows={3}
                  value={revision.text[key as ConsentLanguage]}
                  onChange={e => setRevision({ ...revision, text: { ...revision.text, [key]: e.target.value } })} />
              </label>
            ))}
          </> : <>
            <label>Guardian
              <select className="kh-input mt-1" required value={parent} onChange={e => setParent(e.target.value)}>
                <option value="">Select a guardian</option>
                {profile.guardians.map(g => <option value={g.id} key={g.id}>{g.name}</option>)}
              </select>
            </label>
            {action === "paper" && <>
              <p className="kh-sub">Record only marked choices. Check that the language and versions match the signed form.</p>
              {fields}
              {profile.canUpload && <>
                {forms.length > 0 && !file && <label>Existing form
                  <select className="kh-input" value={documentId} onChange={e => setDocumentId(e.target.value)}>
                    <option value="">No existing form</option>
                    {forms.map(f => <option key={f.id} value={f.id}>{formatDate(f.created_at)} · {f.id.slice(0, 8)}</option>)}
                  </select>
                </label>}
                {!documentId && <label>Attach a scan (optional, up to 20 MB)
                  <input className="kh-input mt-1" type="file" accept="application/pdf,image/*" onChange={e => setFile(e.target.files?.[0] ?? null)} />
                </label>}
                {documentId && !forms.some(f => f.id === documentId) && <p>Scan uploaded and ready to attach.</p>}
              </>}
            </>}
          </>}
          {error && <p role="alert" className="text-red-800">{error}</p>}
          <button disabled={busy || (action === "paper" && !decisions.length)} className="kh-btn kh-btn--primary justify-self-end disabled:opacity-50">
            {busy ? "Saving…" : revision ? "Publish new version" : action === "link" ? "Create link" : "Record decisions"}
          </button>
        </form>}
    </Modal>
  )
}

export function ConsentsTab({ kidId }: { kidId: string }) {
  const router = useRouter()
  const url = "/api/children/" + kidId
  const [action, setAction] = useState<Action | null>(null)
  const [profile, setProfile] = useState<ConsentProfile | null>(null)
  const [forms, setForms] = useState<Form[]>([])
  const [error, setError] = useState("")
  const [version, refresh] = useState(0)
  useEffect(() => {
    let active = true
    async function load() {
      try {
        const data = await request<ConsentProfile>(url + "/consents")
        if (!active) return
        setProfile(data)
        setError("")
        if (data.canViewDocuments) {
          const docs = await request<Form[]>(url + "/documents?category=consent")
          if (active) setForms(docs.filter(f => f.category === "consent"))
        }
      } catch (e) { if (active) setError(failure(e)) }
    }
    void load()
    return () => { active = false }
  }, [url, version])

  const reload = () => { setProfile(null); setForms([]); setError(""); refresh(v => v + 1); router.refresh() }
  const noGuardian = profile && profile.guardians.length === 0
  return (
    <div className="kh-card min-w-0 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="kh-card-title mr-auto">Consents</h2>
        <button className="kh-btn" onClick={reload}>Refresh</button>
        {profile && <PdfDownload href={url + "/consents/pdf"} label="Consents PDF" />}
        {profile && <PdfDownload href={url + "/consents/pdf?blank=1"} label="Blank form" />}
        {profile?.canEdit && !noGuardian && <>
          <button className="kh-btn" onClick={() => setAction("link")}><Link2 size={14} /> Guardian link</button>
          <button className="kh-btn kh-btn--primary" onClick={() => setAction("paper")}><FileText size={14} /> Paper form</button>
        </>}
      </div>
      {profile?.canEdit && noGuardian && <p className="kh-sub mt-3">Add an active guardian with custody to collect decisions.</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-800">{error}</p>}
      {!profile && !error && <p className="kh-sub mt-3">Loading consents…</p>}
      {profile && <>
        <p className="kh-sub my-3">Only a grant for the current version counts. Open a purpose to see its history.</p>
        {currentPurposes(profile.catalog).map(p => {
          const rows = profile.history.filter(r => r.purpose_key === p.key)
          return (
            <div className="flex items-start gap-2 border-t border-[var(--kh-border)] py-3 text-sm" key={p.key}>
              <details className="min-w-0 flex-1">
                <summary className="cursor-pointer">
                  <span className="inline-flex w-[calc(100%-1.5rem)] flex-wrap items-center justify-between gap-2 align-middle">
                    <span className="font-medium">{PURPOSE_LABELS[p.key]} <small>v{p.version}</small></span>
                    <ConsentBadge state={consentState(p, rows[0])} />
                  </span>
                </summary>
                <p className="my-3 [overflow-wrap:anywhere]">{p.text.en}</p>
                {rows.length === 0 && <p className="kh-sub">No decisions recorded.</p>}
                {rows.map(r => {
                  const wording = profile.catalog.find(v => v.key === p.key && v.version === r.purpose_version)
                  const form = forms.find(f => f.id === r.document_id)
                  return <div key={r.id} className="my-2 rounded-lg bg-[var(--kh-ink-50)] p-3 text-xs">
                    <strong className="capitalize">{r.status}</strong> · {formatDate(r.created_at)} · {r.method} · {profile.guardians.find(g => g.id === r.given_by_parent_id)?.name ?? "Former guardian"}
                    <p className="mt-1 [overflow-wrap:anywhere]">v{r.purpose_version} · {LANGUAGES[r.language]} · {wording?.text[r.language]}</p>
                    {form?.file_url && <a className="underline" target="_blank" rel="noreferrer" href={form.file_url}>View signed form</a>}
                  </div>
                })}
              </details>
              {profile.canConfigure && <button className="kh-btn" aria-label={"Revise wording for " + PURPOSE_LABELS[p.key]} title="Revise wording for the whole Kita" onClick={() => setAction(p)}><Pencil size={13} /></button>}
            </div>
          )
        })}
        {action && <ConsentDialog action={action} profile={profile} url={url} forms={forms}
          close={() => setAction(null)} saved={() => { setAction(null); reload() }} />}
      </>}
    </div>
  )
}
