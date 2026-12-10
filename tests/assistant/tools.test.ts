import { describe, it, expect, vi } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"
import { ASSISTANT_TOOLS } from "@/lib/assistant/tools"
import { buildRequest } from "@/lib/assistant/runner"
import { buildSystemBlocks } from "@/lib/assistant/prompt"
import { RESOURCES, type PermissionLevel, type ResourceKey } from "@/lib/permissions/resources"

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }))

const levels = (lvl: PermissionLevel) =>
  Object.fromEntries(RESOURCES.map((r) => [r.key, lvl])) as Record<ResourceKey, PermissionLevel>

describe("assistant tools (cache prefix)", () => {
  it("is declared as a module-level constant", () => {
    const src = readFileSync(path.resolve(__dirname, "../../lib/assistant/tools.ts"), "utf8")
    // Top-level (column 0) `export const`, not built inside a function.
    expect(src).toMatch(/^export const ASSISTANT_TOOLS\b/m)
  })

  it("is deeply frozen so nothing can mutate it per request", () => {
    expect(Object.isFrozen(ASSISTANT_TOOLS)).toBe(true)
    for (const tool of ASSISTANT_TOOLS) {
      expect(Object.isFrozen(tool)).toBe(true)
      expect(Object.isFrozen((tool as { input_schema: object }).input_schema)).toBe(true)
    }
    expect(() => (ASSISTANT_TOOLS as unknown as unknown[]).push({})).toThrow()
  })

  it("is the same object across imports and byte-identical after re-import", async () => {
    const again = await import("@/lib/assistant/tools")
    expect(again.ASSISTANT_TOOLS).toBe(ASSISTANT_TOOLS)
    const before = JSON.stringify(ASSISTANT_TOOLS)
    vi.resetModules()
    const fresh = await import("@/lib/assistant/tools")
    expect(JSON.stringify(fresh.ASSISTANT_TOOLS)).toBe(before)
  })

  it("sends byte-identical tools for every role and request", () => {
    const owner = buildRequest(buildSystemBlocks({ roleName: "Owner", levels: levels("full") }), [{ role: "user", content: "a" }])
    const staff = buildRequest(buildSystemBlocks({ roleName: "Staff", levels: levels("none") }), [{ role: "user", content: "b" }])
    expect(JSON.stringify(owner.tools)).toBe(JSON.stringify(staff.tools))
    expect(JSON.stringify(owner.tools)).toBe(JSON.stringify(ASSISTANT_TOOLS))
    expect(owner.tools!.map((t) => (t as { name: string }).name)).toEqual(["find_staff_member", "show_link", "cite_knowledge"])
  })

  it("keeps the cached system prefix identical across users; only the last block varies", () => {
    const a = buildSystemBlocks({ roleName: "Owner", levels: levels("full") })
    const b = buildSystemBlocks({ roleName: "Assistant", levels: levels("own_only") })
    expect(a[0]).toEqual(b[0])
    expect(a[1]).toEqual(b[1])
    expect(a[1].cache_control).toEqual({ type: "ephemeral" })
    expect(a[2].cache_control).toBeUndefined()
    expect(a[2].text).not.toBe(b[2].text)
  })

  it("uses strict schemas", () => {
    for (const tool of ASSISTANT_TOOLS) {
      const t = tool as { strict?: boolean; input_schema: { additionalProperties?: boolean } }
      expect(t.strict).toBe(true)
      expect(t.input_schema.additionalProperties).toBe(false)
    }
  })
})
