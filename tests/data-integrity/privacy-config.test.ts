import { describe, it, expect } from "vitest"
import { getDatabaseRegion, getFunctionsRegion } from "@/lib/hosting-region"
import { getSubprocessors } from "@/lib/subprocessors"

describe("hosting region", () => {
  it("names the configured AWS region instead of hardcoding one", () => {
    expect(getDatabaseRegion({ SUPABASE_REGION: "eu-west-1" })).toEqual({ code: "eu-west-1", label: "Ireland (eu-west-1)" })
    expect(getDatabaseRegion({ SUPABASE_REGION: "eu-central-1" }).label).toBe("Frankfurt, Germany (eu-central-1)")
    expect(getDatabaseRegion({ SUPABASE_REGION: "eu-central-2" }).label).toBe("Zurich, Switzerland (eu-central-2)")
  })
  it("says so when it isn't configured, and passes unknown codes through", () => {
    expect(getDatabaseRegion({})).toEqual({ code: null, label: "Not configured" })
    expect(getDatabaseRegion({ SUPABASE_REGION: "xx-new-9" }).label).toBe("xx-new-9")
    expect(getFunctionsRegion({ VERCEL_REGION: "fra1" }).label).toBe("Frankfurt, Germany (fra1)")
  })
})

describe("subprocessors", () => {
  const list = getSubprocessors({ SUPABASE_REGION: "eu-west-1" })

  it("lists hosting, database, email and Anthropic with a country each", () => {
    for (const name of ["Vercel Inc.", "Supabase Inc.", "Email provider", "Anthropic PBC"]) {
      const s = list.find((x) => x.name === name)
      expect(s, name).toBeDefined()
      expect(s!.country.length).toBeGreaterThan(0)
    }
    expect(list.find((s) => s.name === "Supabase Inc.")!.location).toContain("Ireland (eu-west-1)")
  })
  it("states that no child or health records go to Anthropic", () => {
    expect(list.find((s) => s.name === "Anthropic PBC")!.dataScope).toMatch(/never sends child, family or health records/)
  })
})
