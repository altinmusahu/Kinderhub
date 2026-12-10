import type Anthropic from "@anthropic-ai/sdk"
import { z } from "zod"
import { KNOWLEDGE_ENTRIES, isComingSoon } from "./knowledge"

// ─────────────────────────────────────────────────────────────────────────────
// The tools array is part of the prompt-cache prefix (render order: tools → system → messages).
// It MUST be byte-identical for every user, role and request: never filter tools per role,
// never inject per-request text. Permission denial happens inside the tool *result* instead.
// assistant.tools.test.ts asserts this stays a frozen module-level constant.
// ─────────────────────────────────────────────────────────────────────────────

// Only entries that are actually usable get a link; coming-soon pages have nothing to click.
const LINKABLE_IDS = KNOWLEDGE_ENTRIES.filter((e) => !isComingSoon(e)).map((e) => e.id)
const ALL_IDS = KNOWLEDGE_ENTRIES.map((e) => e.id)

export const TOOL_FIND_STAFF = "find_staff_member"
export const TOOL_SHOW_LINK = "show_link"
export const TOOL_CITE = "cite_knowledge"

// show_link and cite_knowledge only record metadata for the UI/logs; they never return data
// to the model, so the server can end the turn when they are the only pending calls.
export const TERMINAL_TOOLS: ReadonlySet<string> = new Set([TOOL_SHOW_LINK, TOOL_CITE])

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value)
    for (const v of Object.values(value)) deepFreeze(v)
  }
  return value
}

export const ASSISTANT_TOOLS: readonly Anthropic.Tool[] = deepFreeze([
  {
    name: TOOL_FIND_STAFF,
    description:
      "Look up employees of the user's kindergarten by name. Returns at most 5 matches with id, display_name and position only. " +
      "Use it when the user names a specific employee and the answer has a staff-specific link (link param: staffId). " +
      "If several people match, ask the user which one they mean. If the result says the user is not permitted, do not retry.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "The employee's name as the user wrote it, e.g. \"Arben\" or \"Arben Krasniqi\"." },
      },
      required: ["name"],
      additionalProperties: false,
    },
  },
  {
    name: TOOL_SHOW_LINK,
    description:
      "Show the user a button that opens the page for a knowledge base entry. Call it after writing your answer, only when the user " +
      "has the permission the entry requires. Pass staff_id (an id returned by find_staff_member) for entries whose link param is staffId; otherwise null.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        knowledge_id: { type: "string", enum: LINKABLE_IDS },
        staff_id: { type: ["string", "null"] },
      },
      required: ["knowledge_id", "staff_id"],
      additionalProperties: false,
    },
  },
  {
    name: TOOL_CITE,
    description:
      "Record which knowledge base entries your answer was based on. Call it once at the end of every answer about Kinderhub, " +
      "including answers about coming-soon features and answers where the user lacks permission. Use an empty list if no entry applied.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        knowledge_ids: { type: "array", items: { type: "string", enum: ALL_IDS } },
      },
      required: ["knowledge_ids"],
      additionalProperties: false,
    },
  },
] satisfies Anthropic.Tool[])

// Server-side validation of tool inputs (strict mode guarantees shape, but never trust it blindly).
export const findStaffInputSchema = z.object({ name: z.string().trim().min(1).max(100) })
export const showLinkInputSchema = z.object({
  knowledge_id: z.string().min(1),
  staff_id: z.string().uuid().nullable(),
})
export const citeInputSchema = z.object({ knowledge_ids: z.array(z.string()).max(20) })
