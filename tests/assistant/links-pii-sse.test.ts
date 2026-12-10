import { describe, it, expect } from "vitest"
import { buildHref, levelAllows } from "@/lib/assistant/links"
import { getKnowledgeEntry } from "@/lib/assistant/knowledge"
import { matchTab } from "@/lib/tabs"
import { maskPii } from "@/lib/assistant/pii"
import { parseSseBuffer } from "@/lib/assistant/sse"
import { askAssistantSchema, feedbackSchema } from "@/app/api/modules/ai_assistant/ai_assistant.validation"

const STAFF_ID = "3f1c2a7e-9b4d-4c1e-8a2f-6d5e4c3b2a10"

describe("link building", () => {
  it("substitutes staffId and keeps canonical tab casing", () => {
    const e = getKnowledgeEntry("staff.salary.change")!
    expect(buildHref(e, { staffId: STAFF_ID })).toBe(`/dashboard/staff/${STAFF_ID}?tab=Salary`)
  })

  it("falls back to the list page when a param is missing", () => {
    expect(buildHref(getKnowledgeEntry("staff.salary.change")!, {})).toBe("/dashboard/staff")
    expect(buildHref(getKnowledgeEntry("classes.waitlist.add")!, {})).toBe("/dashboard/classes")
    expect(buildHref(getKnowledgeEntry("families.add_parent")!, {})).toBe("/dashboard/families")
  })

  it("leaves param-less paths untouched", () => {
    expect(buildHref(getKnowledgeEntry("families.export")!, {})).toBe("/dashboard/families")
    expect(buildHref(getKnowledgeEntry("settings.roles")!, {})).toBe("/dashboard/settings/roles")
  })

  it("encodes ids", () => {
    expect(buildHref(getKnowledgeEntry("staff.salary.view")!, { staffId: "a/b" })).toBe("/dashboard/staff/a%2Fb?tab=Salary")
  })
})

describe("levelAllows", () => {
  it.each([
    ["full", "full", undefined, true],
    ["edit", "edit", undefined, true],
    ["edit", "full", undefined, false],
    ["view", "view", undefined, true],
    ["view", "edit", undefined, false],
    ["none", "view", undefined, false],
    ["own_only", "edit", undefined, true],
    ["own_only", "edit", true, true],
    ["own_only", "edit", false, false],
    ["own_only", "full", true, false],
  ] as const)("%s level, %s authority, owns=%s → %s", (level, authority, owns, expected) => {
    expect(levelAllows(level, authority, owns)).toBe(expected)
  })
})

describe("matchTab (case-insensitive ?tab=)", () => {
  const TABS = ["Overview", "Salary", "Leaves"] as const
  it("matches any casing and returns canonical", () => {
    expect(matchTab(TABS, "salary")).toBe("Salary")
    expect(matchTab(TABS, "SALARY")).toBe("Salary")
    expect(matchTab(TABS, " Leaves ")).toBe("Leaves")
  })
  it("returns null for unknown/empty", () => {
    expect(matchTab(TABS, "payroll")).toBeNull()
    expect(matchTab(TABS, null)).toBeNull()
    expect(matchTab(TABS, "")).toBeNull()
  })
})

describe("maskPii", () => {
  it("masks emails and phone numbers and counts them", () => {
    const r = maskPii("Mail arben.k@kopshti.al or call +383 44 123 456, or 044-123-4567")
    expect(r.text).toBe("Mail [email] or call [phone], or [phone]")
    expect(r.redactions).toBe(3)
  })
  it("leaves dates, small numbers and normal text alone", () => {
    const text = "Salary from 10.12.2026 or 2026-12-10, class of 12 kids, 3500 EUR"
    expect(maskPii(text)).toEqual({ text, redactions: 0 })
  })
})

describe("parseSseBuffer", () => {
  it("parses complete events and keeps the remainder", () => {
    const buf = 'event: delta\ndata: {"text":"Hi"}\n\nevent: link\ndata: {"href":"/x"}\n\nevent: done\ndata: {"mess'
    const { events, rest } = parseSseBuffer(buf)
    expect(events).toEqual([{ event: "delta", data: { text: "Hi" } }, { event: "link", data: { href: "/x" } }])
    expect(rest).toBe('event: done\ndata: {"mess')
  })
})

describe("validators", () => {
  it("accepts a valid ask body and trims", () => {
    expect(askAssistantSchema.parse({ message: "  hi  " })).toEqual({ message: "hi" })
  })
  it("rejects empty, too long, and bad conversation ids", () => {
    expect(askAssistantSchema.safeParse({ message: "   " }).success).toBe(false)
    expect(askAssistantSchema.safeParse({ message: "x".repeat(1001) }).success).toBe(false)
    expect(askAssistantSchema.safeParse({ message: "hi", conversationId: "nope" }).success).toBe(false)
    expect(askAssistantSchema.safeParse({ message: "x".repeat(1000), conversationId: STAFF_ID }).success).toBe(true)
  })
  it("validates feedback", () => {
    expect(feedbackSchema.safeParse({ feedback: "up" }).success).toBe(true)
    expect(feedbackSchema.safeParse({ feedback: "down", comment: "wrong tab" }).success).toBe(true)
    expect(feedbackSchema.safeParse({ feedback: "meh" }).success).toBe(false)
  })
})
