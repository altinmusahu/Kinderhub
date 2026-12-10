import { describe, it, expect } from "vitest"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { KNOWLEDGE_ENTRIES, renderKnowledgeForPrompt, getKnowledgeEntry } from "@/lib/assistant/knowledge"
import { RESOURCES } from "@/lib/permissions/resources"

const ROOT = path.resolve(__dirname, "../..")
const RESOURCE_KEYS = new Set<string>(RESOURCES.map((r) => r.key))

// Map a catalog path (e.g. "/dashboard/staff/[staffId]?tab=Salary") to its page.tsx on disk.
function pageFileFor(p: string): string {
  const pathname = p.split("?")[0].replace(/\[(staffId|classId|familyId)\]/g, "[id]")
  return path.join(ROOT, "app", ...pathname.split("/").filter(Boolean), "page.tsx")
}

// Reads `const TABS = [...] as const` straight from a tab component's source.
function readTabs(relFile: string): string[] {
  const src = readFileSync(path.join(ROOT, relFile), "utf8")
  const m = src.match(/const TABS = \[([^\]]+)\] as const/)
  if (!m) throw new Error(`No TABS constant in ${relFile}`)
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1])
}

const TAB_SOURCES: Record<string, string> = {
  "/dashboard/staff/[id]": "app/dashboard/staff/[id]/EmployeeTabs.tsx",
  "/dashboard/classes/[id]": "app/dashboard/classes/[id]/ClassTabs.tsx",
  "/dashboard/families/[id]": "app/dashboard/families/[id]/FamilyTabs.tsx",
}

describe("knowledge catalog integrity", () => {
  it("has unique ids", () => {
    const ids = KNOWLEDGE_ENTRIES.map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it.each(KNOWLEDGE_ENTRIES.map((e) => [e.id, e] as const))("%s: permission resource exists in resources.ts", (_id, e) => {
    if (e.permission) expect(RESOURCE_KEYS.has(e.permission.resource)).toBe(true)
  })

  it.each(KNOWLEDGE_ENTRIES.map((e) => [e.id, e] as const))("%s: path matches an existing route folder", (_id, e) => {
    expect(e.path.startsWith("/dashboard")).toBe(true)
    expect(existsSync(pageFileFor(e.path)), `missing ${pageFileFor(e.path)}`).toBe(true)
  })

  it.each(KNOWLEDGE_ENTRIES.map((e) => [e.id, e] as const))("%s: path params declared exactly", (_id, e) => {
    const inPath = [...e.path.matchAll(/\[(\w+)\]/g)].map((m) => m[1]).sort()
    expect(inPath).toEqual([...(e.pathParams ?? [])].sort())
  })

  it("every ?tab= value uses the canonical casing of the page's TABS constant", () => {
    const tabCache = new Map<string, string[]>()
    for (const e of KNOWLEDGE_ENTRIES) {
      const [pathname, query] = e.path.split("?")
      if (!query) continue
      const tab = new URLSearchParams(query).get("tab")
      if (!tab) continue
      const key = pathname.replace(/\[(staffId|classId|familyId)\]/g, "[id]")
      const src = TAB_SOURCES[key]
      expect(src, `${e.id}: no TABS source registered for ${key}`).toBeDefined()
      if (!tabCache.has(src)) tabCache.set(src, readTabs(src))
      expect(tabCache.get(src), `${e.id}: tab "${tab}"`).toContain(tab)
    }
  })

  it("has non-empty steps and titles", () => {
    for (const e of KNOWLEDGE_ENTRIES) {
      expect(e.title.trim(), e.id).not.toBe("")
      expect(e.steps.length, e.id).toBeGreaterThan(0)
    }
  })

  it("marks the known placeholder pages as coming_soon", () => {
    for (const id of ["billing.invoices", "messages.inbox", "calendar.events", "settings.invitations",
      "settings.parent_portal", "settings.notifications", "settings.integrations", "overview.dashboard"]) {
      expect(getKnowledgeEntry(id)?.status, id).toBe("coming_soon")
    }
    expect(getKnowledgeEntry("staff.salary.change")?.status ?? "available").toBe("available")
  })

  it("renders deterministically (stable cache prefix) and includes every entry", () => {
    const a = renderKnowledgeForPrompt()
    const b = renderKnowledgeForPrompt()
    expect(a).toBe(b)
    for (const e of KNOWLEDGE_ENTRIES) expect(a).toContain(`### ${e.id} — `)
    expect(a).toContain("status: COMING SOON")
  })
})
