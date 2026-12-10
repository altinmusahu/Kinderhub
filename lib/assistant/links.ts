import type { PermissionLevel } from "@/lib/permissions/resources"
import type { Authority, KnowledgeEntry, PathParam } from "./knowledge"

export type AssistantLink = { knowledge_id: string; label: string; href: string }

const PARAM_RE = /\[(staffId|classId|familyId)\]/g

// Mirrors can()'s level semantics without the DB round-trip, for deciding whether to render a link.
// ownsTarget: for own_only, whether the linked record is the user's own (undefined = not record-specific).
export function levelAllows(level: PermissionLevel, authority: Authority, ownsTarget?: boolean): boolean {
  switch (level) {
    case "full":
      return true
    case "edit":
      return authority !== "full"
    case "view":
      return authority === "view"
    case "own_only":
      return authority !== "full" && ownsTarget !== false
    default:
      return false
  }
}

// Builds the href for an entry. Params we can fill (only staffId in v1) are substituted; if any
// required param is missing, the link falls back to the list page in front of the first dynamic
// segment (e.g. "/dashboard/classes/[classId]?tab=Roster" → "/dashboard/classes").
// The `?tab=` value is copied verbatim from the catalog, which uses the canonical tab casing.
export function buildHref(entry: KnowledgeEntry, params: Partial<Record<PathParam, string>>): string {
  const required = entry.pathParams ?? []
  const missing = required.some((p) => !params[p])
  if (missing) {
    const idx = entry.path.indexOf("/[")
    return idx === -1 ? entry.path : entry.path.slice(0, idx)
  }
  return entry.path.replace(PARAM_RE, (_m, name: PathParam) => encodeURIComponent(params[name]!))
}

export function toLink(entry: KnowledgeEntry, params: Partial<Record<PathParam, string>>): AssistantLink {
  return { knowledge_id: entry.id, label: entry.title, href: buildHref(entry, params) }
}
