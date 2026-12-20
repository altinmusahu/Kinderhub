import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"
import { fakeSupabase, type Query } from "../security/fake-supabase"
import { hasCustodyFile, needsCustodyFile, type CustodyDoc } from "@/lib/custody"

const T1 = "11111111-1111-4111-8111-111111111111"
const FAM = "44444444-4444-4444-8444-444444444444"
const OTHER_FAM = "44444444-4444-4444-8444-444444444445"
const MOM = "99999999-9999-4999-8999-999999999991"
const DAD = "99999999-9999-4999-8999-999999999992"

const custody = (d: Partial<CustodyDoc>): CustodyDoc => ({ family_id: null, parent_id: null, category: "custody", ...d })
const mom = { id: MOM, family_id: FAM, has_legal_custody: true }
const dad = { id: DAD, family_id: FAM, has_legal_custody: true }

describe("custody file uploaded — derived from documents", () => {
  it("a custody document on the guardian covers only that guardian", () => {
    const docs = [custody({ parent_id: MOM, family_id: FAM })]
    expect(hasCustodyFile(mom, docs)).toBe(true)
    expect(hasCustodyFile(dad, docs)).toBe(false)
    expect(needsCustodyFile([mom, dad], docs)).toBe(true)
  })
  it("a custody document on the family (no specific parent) covers every guardian", () => {
    const docs = [custody({ family_id: FAM })]
    expect(hasCustodyFile(mom, docs)).toBe(true)
    expect(hasCustodyFile(dad, docs)).toBe(true)
    expect(needsCustodyFile([mom, dad], docs)).toBe(false)
  })
  it("other categories, other families and uncategorised documents don't count", () => {
    const docs = [
      custody({ family_id: FAM, category: "id" }),
      custody({ family_id: FAM, category: null }),
      custody({ family_id: OTHER_FAM }),
      custody({ parent_id: "someone-else" }),
    ]
    expect(needsCustodyFile([mom], docs)).toBe(true)
  })
  it("guardians without legal custody never need a file; a parent with no family isn't covered by family docs", () => {
    expect(needsCustodyFile([{ ...mom, has_legal_custody: false }, { ...dad, has_legal_custody: null }], [])).toBe(false)
    expect(hasCustodyFile({ id: MOM, family_id: null }, [custody({ family_id: null })])).toBe(false)
  })
})

// ── FamiliesRepository uses the derivation (list pill + family detail) ──────────────────────
const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof import("../security/fake-supabase").fakeSupabase>,
  docs: [] as Record<string, unknown>[],
  upload: vi.fn(),
}))
vi.mock("@/lib/supabase-admin", () => ({ get supabaseAdmin() { return h.db } }))

import { FamiliesRepository } from "@/app/api/modules/families/families.repository"

function resolve(q: Query) {
  if (q.table === "families" && q.eq.id) return { data: {
    id: FAM, name: "Keller", status: "active", plan: "x", balance: 0, created_at: "2026-01-01",
    parents: [
      { id: MOM, family_id: FAM, firstname: "Lea", lastname: "Keller", has_legal_custody: true, created_at: "2026-01-01" },
      { id: DAD, family_id: FAM, firstname: "Tom", lastname: "Keller", has_legal_custody: true, created_at: "2026-01-02" },
    ],
    kids: [],
  }, error: null }
  if (q.table === "families") return { data: [
    { id: FAM, name: "Keller", parents: [{ id: MOM, family_id: FAM, firstname: "Lea", lastname: "Keller", has_legal_custody: true }], kids: [] },
    { id: OTHER_FAM, name: "Frei", parents: [{ id: DAD, family_id: OTHER_FAM, firstname: "Tom", lastname: "Frei", has_legal_custody: true }], kids: [] },
  ], error: null }
  if (q.table === "documents") return { data: h.docs, error: null }
  // Balance = invoices − payments (computed since invoicing); none here.
  if (q.table === "billing" || q.table === "payments") return { data: [], error: null }
  throw new Error(`unexpected ${q.op} ${q.table}`)
}

beforeEach(() => {
  h.db = fakeSupabase(resolve)
  h.docs = []
})

describe("FamiliesRepository — custody pill and per-guardian status", () => {
  it("list: the pill follows the custody documents; only the tenant's custody documents are read", async () => {
    h.docs = [{ family_id: FAM, parent_id: null, category: "custody" }]
    const rows = await FamiliesRepository.findAllWithDetails(T1)
    expect(rows.map((r) => [r.name, r.needs_custody_file])).toEqual([["Keller", false], ["Frei", true]])
    const q = h.db.queries.find((x) => x.table === "documents")
    expect(q?.eq).toEqual({ tenant_id: T1, category: "custody" })
    // The old boolean is not read any more.
    expect(h.db.queries.find((x) => x.table === "families")?.columns).not.toMatch(/has_legal_custody_file_uploaded/)
  })
  it("detail: each guardian gets custody_file_uploaded from the documents", async () => {
    h.docs = [{ family_id: FAM, parent_id: MOM, category: "custody" }]
    const fam = await FamiliesRepository.findByIdWithDetails(FAM, T1)
    expect(fam?.parents.map((p) => [p.firstname, p.custody_file_uploaded])).toEqual([["Lea", true], ["Tom", false]])
    expect(fam?.needs_custody_file).toBe(true)
  })
})

// ── Uploading a custody file sets the category; nothing writes the old flag ─────────────────
vi.mock("@/lib/get-tenant", () => ({ getTenant: async () => ({ sub: "u1", tenant_id: T1, email: "a@b.c", role: "x", exp: 0 }) }))
vi.mock("@/lib/permissions/can", () => ({ can: async () => true, hasAnyAccess: async () => true }))
vi.mock("@/lib/log-activity", () => ({ logActivity: vi.fn() }))
vi.mock("@/app/api/modules/documents/documents.service", () => ({ DocumentsService: { upload: h.upload } }))

import { POST as uploadDocument } from "@/app/api/documents/route"
import { documentCategorySchema } from "@/app/api/modules/documents/documents.validation"

function form(fields: Record<string, string>) {
  const fd = new FormData()
  fd.append("file", new File(["x"], "custody.pdf", { type: "application/pdf" }))
  for (const [k, v] of Object.entries(fields)) fd.append(k, v)
  return new NextRequest("http://x/api/documents", { method: "POST", body: fd })
}

describe("POST /api/documents — category", () => {
  beforeEach(() => { h.upload.mockReset(); h.upload.mockResolvedValue({ id: "d1" }) })
  it("passes category 'custody' through with the caller's tenant", async () => {
    const res = await uploadDocument(form({ family_id: FAM, category: "custody" }))
    expect(res.status).toBe(201)
    expect(h.upload).toHaveBeenCalledWith(expect.objectContaining({ tenant_id: T1, family_id: FAM, parent_id: null, category: "custody" }))
  })
  it("no category → null; unknown category → 400 and nothing uploaded", async () => {
    await uploadDocument(form({ family_id: FAM }))
    expect(h.upload).toHaveBeenLastCalledWith(expect.objectContaining({ category: null }))
    h.upload.mockClear()
    const res = await uploadDocument(form({ family_id: FAM, category: "passport-scan" }))
    expect(res.status).toBe(400)
    expect(h.upload).not.toHaveBeenCalled()
  })
  it("schema accepts exactly the five categories", () => {
    for (const c of ["custody", "id", "medical", "contract", "other"]) expect(documentCategorySchema.parse(c)).toBe(c)
    expect(documentCategorySchema.parse("")).toBeNull()
    expect(() => documentCategorySchema.parse("Custody")).toThrow()
  })
})
