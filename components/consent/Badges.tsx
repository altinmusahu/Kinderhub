import { CameraOff } from "lucide-react"
import type { ConsentState } from "@/lib/consent"

export function NoPhoto() {
  return <span title="No photo · no current in-app consent" role="img" aria-label="No photo"
    className="absolute -right-1.5 -bottom-1.5 rounded-full border border-white bg-red-100 p-1 text-red-900">
    <CameraOff size={12} aria-hidden />
  </span>
}

export function ConsentBadge({ state }: { state: ConsentState }) {
  const tone = state === "granted" ? "bg-[var(--kh-sage-bg)] text-[var(--kh-sage-d)]" :
    state === "denied" || state === "withdrawn" ? "bg-red-50 text-red-900" : "bg-[var(--kh-ink-50)] text-[var(--kh-ink-700)]"
  return <span className={"inline-flex rounded-full px-2 py-1 text-xs font-medium capitalize " + tone}>{state}</span>
}
