import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { NextRequest } from "next/server"

const { getTenant } = vi.hoisted(() => ({ getTenant: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/get-tenant", () => ({ getTenant }))

const ENV = {
  RAILWAY_BUCKET_NAME: "test-bucket",
  RAILWAY_BUCKET_ENDPOINT: "https://storage.example.test",
  RAILWAY_BUCKET_REGION: "auto",
  RAILWAY_BUCKET_ACCESS_KEY_ID: "test-id",
  RAILWAY_BUCKET_SECRET_ACCESS_KEY: "test-secret",
  RAILWAY_BUCKET_FORCE_PATH_STYLE: "",
}

async function get(slug: string) {
  const { GET } = await import("@/app/api/feature-videos/[slug]/route")
  return GET({} as NextRequest, { params: Promise.resolve({ slug }) })
}

beforeEach(() => {
  vi.resetModules() // the S3 client is cached per module
  getTenant.mockReset().mockResolvedValue({ sub: "u1", tenant_id: "t1" })
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("GET /api/feature-videos/[slug]", () => {
  it("401 without a session, also for an unknown slug", async () => {
    getTenant.mockRejectedValue(new Error("Unauthorized"))
    expect((await get("enrollment")).status).toBe(401)
    expect((await get("nope")).status).toBe(401)
  })

  it("404 for anything outside the allowlist", async () => {
    for (const slug of ["nope", "constructor", "__proto__", "RosterStory.mp4", "../roster"]) {
      expect((await get(slug)).status).toBe(404)
    }
  })

  it.each([
    ["enrollment", "EnrollmentStory.mp4"],
    ["roster", "RosterStory.mp4"],
    ["supervision", "SupervisionStory.mp4"],
    ["classes", "ClassesStory.mp4"],
  ])("%s redirects to its own signed video", async (slug, key) => {
    const res = await get(slug)
    expect(res.status).toBe(302)
    expect(res.headers.get("cache-control")).toBe("no-store")
    const url = new URL(res.headers.get("location")!)
    expect(url.host).toBe("test-bucket.storage.example.test")
    expect(url.pathname).toBe(`/${key}`)
    expect(url.searchParams.get("X-Amz-Expires")).toBe("21600")
    expect(url.searchParams.get("response-content-type")).toBe("video/mp4")
    expect(url.searchParams.has("x-amz-checksum-mode")).toBe(false)
    expect(url.href).not.toContain("test-secret")
  })

  it("supports path-style URLs for older buckets", async () => {
    vi.stubEnv("RAILWAY_BUCKET_FORCE_PATH_STYLE", "true")
    const url = new URL((await get("roster")).headers.get("location")!)
    expect(url.host).toBe("storage.example.test")
    expect(url.pathname).toBe("/test-bucket/RosterStory.mp4")
  })

  it("503 with a generic message when a variable is missing; the log names it", async () => {
    vi.stubEnv("RAILWAY_BUCKET_REGION", "")
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await get("roster")
    expect(res.status).toBe(503)
    expect(JSON.stringify(await res.json())).not.toContain("RAILWAY")
    const logged = JSON.stringify(log.mock.calls)
    expect(logged).toContain("RAILWAY_BUCKET_REGION")
    expect(logged).not.toContain("test-secret")
  })
})
