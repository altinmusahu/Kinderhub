import type { KnowledgeEntry } from "./types"
import { STAFF_ENTRIES } from "./staff"
import { CLASS_ENTRIES } from "./classes"
import { FAMILY_ENTRIES } from "./families"
import { FOOD_ENTRIES } from "./food-supplies"
import { DOCUMENT_ENTRIES } from "./documents"
import { SETTINGS_ENTRIES } from "./settings"
import { COMING_SOON_ENTRIES } from "./coming-soon"

export type { KnowledgeEntry, KnowledgeStatus, PathParam, Authority } from "./types"

export const KNOWLEDGE_ENTRIES: readonly KnowledgeEntry[] = [
  ...STAFF_ENTRIES,
  ...CLASS_ENTRIES,
  ...FAMILY_ENTRIES,
  ...FOOD_ENTRIES,
  ...DOCUMENT_ENTRIES,
  ...SETTINGS_ENTRIES,
  ...COMING_SOON_ENTRIES,
]

const BY_ID = new Map(KNOWLEDGE_ENTRIES.map((e) => [e.id, e]))

export function getKnowledgeEntry(id: string): KnowledgeEntry | undefined {
  return BY_ID.get(id)
}

export function isComingSoon(entry: KnowledgeEntry): boolean {
  return entry.status === "coming_soon"
}

function renderEntry(e: KnowledgeEntry): string {
  const meta = [
    `module: ${e.module}`,
    e.permission ? `requires: ${e.permission.resource} ≥ ${e.permission.authority}` : "requires: any signed-in user",
    isComingSoon(e) ? "status: COMING SOON (not available yet)" : null,
    e.pathParams?.length ? `link param: ${e.pathParams.join(", ")}` : null,
  ].filter(Boolean).join(" | ")

  const lines = [`### ${e.id} — ${e.title}`, meta]
  e.steps.forEach((s, i) => lines.push(`${i + 1}. ${s}`))
  for (const n of e.notes ?? []) lines.push(`Note: ${n}`)
  if (e.keywords?.length) lines.push(`Keywords: ${e.keywords.join(", ")}`)
  return lines.join("\n")
}

// Deterministic serialisation: same input → byte-identical output, so the prompt cache hits.
// Never put timestamps, ids or per-tenant data in here.
export function renderKnowledgeForPrompt(entries: readonly KnowledgeEntry[] = KNOWLEDGE_ENTRIES): string {
  return [
    "# Kinderhub knowledge base",
    "Each entry: id — title, then requirements and the exact UI steps.",
    "",
    entries.map(renderEntry).join("\n\n"),
  ].join("\n")
}
