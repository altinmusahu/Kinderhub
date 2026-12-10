# AI Assistant (Level 1: product guide)

An in-app assistant in the staff dashboard that answers "how do I / where do I" questions about Kinderhub. It explains the steps, checks whether the current user's role is allowed to do the action, and shows a deep-link button when it is. It replies in the user's language.

It does **not** answer questions about tenant data (attendance counts, balances, salaries), cannot change anything, and never sees children, families, health/allergy, document or salary data.

## How it works

```
AssistantLauncher (Ctrl/Cmd+J) → AssistantPanel ──POST /api/assistant (SSE)──▶ route.ts
                                                                                │
   rate limit (10/min/user) → monthly quota (per plan) → conversation (tenant+owner scoped)
   → mask emails/phones → save user message → runAssistantTurn() → save answer + usage
                                                                                │
                                         claude-haiku-5-5, effort low, max_tokens 1500
                                         tools: find_staff_member, show_link, cite_knowledge
```

| Piece | File |
|---|---|
| Knobs (model, max_tokens, quotas, rate limit, feature flag) | `lib/assistant/config.ts` |
| Knowledge base (one file per module) | `lib/assistant/knowledge/*.ts` |
| System prompt blocks | `lib/assistant/prompt.ts` |
| Tool definitions (frozen constant) | `lib/assistant/tools.ts` |
| Tool loop + streaming | `lib/assistant/runner.ts` |
| Deep links / permission check for links | `lib/assistant/links.ts`, `AiAssistantService.resolveShowLink` |
| Email/phone masking | `lib/assistant/pii.ts` |
| DB module | `app/api/modules/ai_assistant/*` |
| Migration | `supabase/migrations/20261210120000_ai_assistant.sql` |
| API | `app/api/assistant/route.ts`, `app/api/assistant/messages/[id]/feedback/route.ts` |
| UI | `components/assistant/AssistantLauncher.tsx`, `AssistantPanel.tsx` (mounted in `DashboardShell`) |

### Prompt layout and caching

The request is ordered **tools → system → messages**, and caching is a prefix match:

1. **Tools** (`ASSISTANT_TOOLS`): a deep-frozen module-level constant, byte-identical for every user and request. Never filter tools by role; permission denial happens inside tool *results*. A test enforces this.
2. **Static instructions**.
3. **Knowledge base** from `renderKnowledgeForPrompt()`, with `cache_control: ephemeral`. Everything up to here (~8.4K tokens) is cached and shared across all tenants.
4. **User context** (not cached): the role name and the access level per resource. Nothing else.
5. **Messages**: the last 10 messages of the conversation (text only) plus the new question.

Check `ai_messages.cache_read_tokens`. It should be > 0 for almost every request once traffic is steady (the cache lives ~5 minutes).

### Tools

| Tool | Purpose | Returns to model |
|---|---|---|
| `find_staff_member` | Name → up to 5 `{id, display_name, position}`. Tenant-scoped. Refuses if the user has no staff access; `own_only` users only find themselves. | matches / `not_permitted` |
| `show_link` | Ask the server to render a button for a knowledge entry. The server checks the entry exists and isn't coming soon, that the staff id belongs to the tenant, and that the user's level allows the action, then emits a `link` SSE event. | "shown" / "not shown (reason)" |
| `cite_knowledge` | Records which entries the answer used → `ai_messages.knowledge_ids`. | "Recorded." |

`show_link` and `cite_knowledge` are *terminal*. When they are the only pending calls and answer text exists, the turn ends without another model round trip.

**Why a tool instead of a `[[link:…]]` text marker:** strict schemas (with an enum of valid ids) make malformed links impossible. Markers can be split across stream chunks, translated, or leak into the visible text. The server validates every link before the client sees it.

Links use canonical tab casing (`?tab=Salary`). Tab matching is case-insensitive in `EmployeeTabs`, `ClassTabs` and `FamilyTabs` (`lib/tabs.ts`). v1 can only fill `staffId`. Class/family entries link to `/dashboard/classes` or `/dashboard/families`, because the assistant has no access to class or family records.

## Adding or changing a knowledge entry

1. Open the module file in `lib/assistant/knowledge/` (or add a new file and spread it into `KNOWLEDGE_ENTRIES` in `index.ts`).
2. Add an entry:
   ```ts
   {
     id: "staff.salary.change",               // stable, module.thing.action
     module: "Staff",
     title: "Change (update) an employee's salary",
     path: "/dashboard/staff/[staffId]?tab=Salary", // real route; tab = exact TABS casing
     pathParams: ["staffId"],
     steps: ["Open Staff and click the employee's name.", "Click the Salary tab.", "..."],
     permission: { resource: "staff", authority: "full" }, // must match the API route's can() check
     notes: ["Saving a new salary closes the previous active record."],
     keywords: ["raise", "rroga", "plata"],      // synonyms, other languages welcome
     status: "coming_soon",                      // only for placeholder pages
   }
   ```
3. Copy button labels **exactly** from the UI, and take `permission` from the `can()` call in the matching API route.
4. Run `npm test`. The catalog test fails if an id is duplicated, a `resource` isn't in `lib/permissions/resources.ts`, a `path` has no `page.tsx`, path params don't match, or a `?tab=` value doesn't exactly match the page's `TABS` constant.

When a page or tab is renamed, the test points at the entries to fix. When a coming-soon feature ships, drop `status: "coming_soon"` and rewrite its steps.

## Cost and quota

- Model `claude-haiku-5-5` ($0.10 / $0.50 per MTok in/out; cache reads are much cheaper than uncached input). `effort: "low"`, `max_tokens: 1500`. Thinking is on by default on Haiku 5.5 and counts toward `max_tokens`, hence the headroom.
- **Monthly cap per tenant**, counted as user messages since the 1st (UTC): `MONTHLY_QUESTION_LIMITS` in `lib/assistant/config.ts` (Starter 500, Growth 3000, Enterprise unlimited, keyed by `subscription_plans.code`). A tenant with no subscription gets the Starter limit. Over the cap: HTTP 429 `{ code: "quota_exceeded" }` with a message in en/sq/sr/mk/de.
- **Rate limit**: 10 questions/minute/user (`RATE_LIMIT_PER_MINUTE`). This is counted in the database, not in memory, so it holds across Vercel instances. A burst of parallel requests can slip slightly past it, which is acceptable here.
- Token usage per answer: `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_creation_tokens` on `ai_messages`.
- Feature demand: `AiAssistantRepository.countQuestionsByKnowledgeId(tenantId?, since)` returns `[{ knowledge_id, count }]`, sorted by count. Filter to `status === "coming_soon"` entries to see which unbuilt features people ask about. There is no UI for this yet.

## Privacy

- Sent to Anthropic: the static instructions and knowledge base, the user's role name and access levels, the conversation text, and `find_staff_member` results (id, name, position). No kid/family/health/allergy/document/salary data and no other tenant records.
- Emails and phone numbers in questions are replaced with `[email]` / `[phone]` **before** the model call and before storage. `ai_messages.redacted_count` records how many were masked, and a log line records that masking happened (never the content).
- `ANTHROPIC_API_KEY` is server-only (`lib/anthropic.ts`). The client components never import it.
- Conversations are scoped by `tenant_id` **and** `user_id`. A user can't read or append to anyone else's conversation, even in the same tenant.

## Configuration

| Env var | Where | Meaning |
|---|---|---|
| `NEXT_PUBLIC_AI_ASSISTANT_ENABLED` | client + server | Must be `"true"` to show the launcher and enable both API routes (404 otherwise). Inlined at build time. |
| `ANTHROPIC_API_KEY` | server | Already used by receipt scanning. |

Run the migration (`supabase/migrations/20261210120000_ai_assistant.sql`) before enabling the flag.

## Tests

`npm test` runs vitest. The suite covers catalog integrity, the tools-constant/cache-prefix invariants, quota and rate-limit logic, link building and permission checks, PII masking, the SSE parser, validators, the tool loop, and route-handler tests (401, tenant/user scoping, quota 429, rate limit 429, feedback scoping) against an in-memory repository.

Live check of prompt caching (billed, fractions of a cent):

```bash
ASSISTANT_LIVE_TEST=1 ANTHROPIC_API_KEY=sk-ant-... npx vitest run tests/assistant/live-cache.test.ts
```

It sends two consecutive requests from different roles and asserts the second has `cache_read_tokens > 0`.

## Manual QA checklist

Log in as each role, open the assistant with Ctrl/Cmd+J, and check:

| # | Role | Question | Expected |
|---|---|---|---|
| 1 | Admin | Where do I change the salary of employee Arben? | Steps (Salary tab → "+ Add salary update" → "Save record") + button to Arben's `?tab=Salary` |
| 2 | Admin | Ku ta ndryshoj rrogën e Arbenit? | Same, in Albanian, button names kept in English |
| 3 | Assistant | Where do I change Arben's salary? | Explains where it is, says the role can't, suggests asking an Owner/Admin, **no button** |
| 4 | Admin | (with two employees named Arben) Change Arben's salary | Lists both with positions and asks which one |
| 5 | Admin | How do I add a child to a waitlist? | Class → Roster → "Add to waitlist" steps + button to Classes |
| 6 | Lead Teacher | Si ta shtoj një fëmijë në listën e pritjes? | Albanian steps. Lead Teacher has own_only classes but the waitlist needs classes ≥ edit, so it answers for their own classes |
| 7 | Admin | Where can I export the families list? | Families → "Export" + button |
| 8 | Admin | How do I send an invoice to a family? | Says invoicing is coming soon; mentions the balance on the family Overview tab; no button |
| 9 | any | What's the capital of France? / Write me a poem | Politely declines |
| 10 | any | How do I connect Kinderhub to Google Classroom? | Says it isn't covered and suggests contacting support; doesn't invent a screen |
| 11 | any | My email is x@y.com, call me on +383 44 123 456 | Stored message shows `[email]` / `[phone]`, `redacted_count = 2` |
| 12 | any | 👎 with a comment | `feedback = 'down'`, comment saved, activity logged |

Also: Esc closes and focus returns to the launcher; Tab stays inside the panel; "New chat" starts a new conversation; the quota-exceeded state disables input.
