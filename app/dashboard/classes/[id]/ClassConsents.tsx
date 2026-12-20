"use client"

import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { createPortal, flushSync } from "react-dom"
import Link from "next/link"
import { Printer } from "lucide-react"
import { consentChecks, PURPOSE_LABELS, type ConsentMatrix } from "@/lib/consent"
import { ConsentBadge } from "@/components/consent/Badges"
import { formatDate } from "@/components/ui/helper"
import { Avatar } from "./Avatar"

type Matrix = ConsentMatrix & { canShare: boolean }
type Contact = { name: string; email: string | null; phone: string | null }
type Report = { matrix: Matrix } | { contacts: Contact[] }
const MatrixContext = createContext<Matrix | null | undefined>(undefined)
export const useMatrix = () => useContext(MatrixContext)

export function useClassConsents(classId: string, tab = "") {
  const [matrix, setMatrix] = useState<Matrix | null>()
  useEffect(() => {
    let controller: AbortController
    async function load() {
      controller?.abort()
      controller = new AbortController()
      const { signal } = controller
      try {
        const response = await fetch("/api/classes/" + classId + "/consents", { cache: "no-store", signal })
        const data = response.ok ? await response.json() : null
        if (!signal.aborted) setMatrix(data)
      } catch { if (!signal.aborted) setMatrix(null) }
    }
    void load()
    window.addEventListener("focus", load)
    return () => { controller.abort(); window.removeEventListener("focus", load) }
  }, [classId, tab])
  return matrix
}

export function ClassConsentProvider({ classId, tab, children }: { classId: string; tab: string; children: ReactNode }) {
  const matrix = useClassConsents(classId, tab)
  return <MatrixContext.Provider value={matrix}>{children}</MatrixContext.Provider>
}

export function KidAvatar({ name, kidId, size }: { name: string; kidId: string; size: number }) {
  const matrix = useMatrix()
  const permitted = matrix?.kids.find(k => k.id === kidId)?.states.photos_internal_app === "granted"
  return <Avatar name={name} size={size} noPhoto={!permitted} />
}

function MatrixTable({ matrix, print }: { matrix: Matrix; print?: boolean }) {
  return (
    <table className="kh-table">
      <thead><tr>
        <th scope="col">Child</th>
        {matrix.purposes.map(p => <th key={p.key} scope="col" title={p.text.en} style={{ whiteSpace: "normal" }}>
          {PURPOSE_LABELS[p.key]} <small>v{p.version}</small>
        </th>)}
      </tr></thead>
      <tbody>{matrix.kids.map(k =>
        <tr key={k.id}>
          <td>{print ? k.name : <Link className="flex items-center gap-3 whitespace-nowrap hover:underline" href={"/dashboard/kids/" + k.id + "?tab=Consents"}>
            <KidAvatar name={k.name} kidId={k.id} size={26} />{k.name}
          </Link>}</td>
          {matrix.purposes.map(p => <td key={p.key}>{print ? k.states[p.key] : <ConsentBadge state={k.states[p.key]} />}</td>)}
        </tr>)}</tbody>
    </table>
  )
}

// Print just the requested report, outside the dashboard's scrolling panels.
// Parent directories never contain the consent matrix or children's names.
function Printable({ data, title }: { data: Report; title: string }) {
  return createPortal(
    <section className="kh-print-area kh-print-only" id="consent-print">
      <style>{`@media print {
        body:has(> #consent-print) > :not(#consent-print) { display: none !important }
        #consent-print th, #consent-print td { color: black; padding: 6px; border: 1px solid #bbb; font-size: 10pt; overflow-wrap: anywhere; white-space: normal }
        #consent-print tr { break-inside: avoid }
      }`}</style>
      <h1 className="kh-h1">{title} · {"matrix" in data ? "Class consents" : "Parent contacts"}</h1>
      <p className="my-3 text-sm">{formatDate(new Date())} · {"matrix" in data
        ? "Internal use only. Only current grants count as permission." : "For parents in this class only."}</p>
      {"matrix" in data ? <MatrixTable matrix={data.matrix} print /> :
        <table className="kh-table">
          <thead><tr><th>Guardian</th><th>Email</th><th>Phone</th></tr></thead>
          <tbody>{data.contacts.map((c, i) => <tr key={i}><td>{c.name}</td><td>{c.email}</td><td>{c.phone}</td></tr>)}</tbody>
        </table>}
    </section>, document.body)
}

export function ClassConsents({ classId, title }: { classId: string; title: string }) {
  const matrix = useMatrix()
  const [report, setReport] = useState<Report | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    const clear = () => setReport(null)
    window.addEventListener("afterprint", clear)
    return () => window.removeEventListener("afterprint", clear)
  }, [])
  async function print(mode: "print" | "contacts") {
    setBusy(true)
    setError("")
    try {
      const res = await fetch("/api/classes/" + classId + "/consents?mode=" + mode, { cache: "no-store" })
      if (!res.ok) throw new Error()
      const data = await res.json()
      if (mode === "contacts" && !data.length) return setError("No consenting guardian contacts are available to share.")
      flushSync(() => setReport(mode === "contacts" ? { contacts: data } : { matrix: data }))
      window.print()
    } catch { setError("Could not prepare the report. Please try again.") }
    finally { setBusy(false) }
  }
  if (!matrix) return <p className="kh-sub">{matrix === null ? "Could not load consents. Reload the page." : "Loading consents…"}</p>
  const count = consentChecks(matrix).missing("photos_internal_app").length
  return (
    <div className="kh-card min-w-0">
      <div className="flex flex-wrap items-center gap-2 p-4">
        <div className="mr-auto">
          <h2 className="kh-card-title">Class consents</h2>
          <p className="kh-sub mt-1">{matrix.kids.length} children · {count} without in-app photo consent</p>
        </div>
        {matrix.canShare && <button className="kh-btn" disabled={busy} onClick={() => print("contacts")}><Printer size={14} /> Parent contact list</button>}
        <button className="kh-btn kh-btn--primary" disabled={busy} onClick={() => print("print")}><Printer size={14} /> Print report</button>
      </div>
      {error && <p role="alert" className="px-4 pb-3 text-sm text-red-800">{error}</p>}
      <div className="kh-table-scroll overflow-x-auto"><MatrixTable matrix={matrix} /></div>
      <p className="kh-sub p-4">Only current grants count. Outdated decisions refer to earlier wording. Select a child to review their history.</p>
      {report && <Printable data={report} title={title} />}
    </div>
  )
}
