## Kinderhub project rules

Stack: Next.js App Router, React 19, TypeScript, Supabase (Postgres + Storage), Tailwind v4, custom `kh-*` design system, Zod, JWT auth, Vercel. Target market: Swiss Kitas.

Code conventions
- Module split: `*.types.ts`, `*.validation.ts` (Zod), `*.repository.ts`, `*.service.ts`.
- Tenant isolation in the application layer: every table has tenant_id; every query is scoped via getTenant(). No RLS.
- Text "enums" validated with Zod, not Postgres enum types.
- Permissions: catalog in lib/permissions/resources.ts, can() helper, tables roles + role_permissions + users.role_id. A new resource = catalog entry + seeded role_permissions rows for every tenant's system roles + a row in the Settings → Team & access matrix.
- Every mutating route calls logActivity() with entityType/entityId.
- UI: kh-* classes/tokens, Instrument Serif headings, Geist UI, Modal.tsx primitives, DataTable, kh-tab*, kh-stat-card, kh-field-grid; must work on mobile widths.
- Dates DD/MM/YYYY. New money columns: integer minor units + currency_id → currency.

Database rules (MANDATORY)
- D1. NEVER connect to or run SQL against the live/remote database (no psql, no pooler, no REST writes, no `supabase db push`). Only write migration files in supabase/migrations/ (timestamped). At the end of each task list the files in the order I must run them, and what each does in one line.
- D2. Before designing anything, read supabase/migrations/ and the schema; output a table "Need → existing table/column → extend or new → why". Extend existing tables whenever they model the concept. Never create a table that overlaps an existing one; if unsure, stop and ask.
- D3. Canonical tables (reuse, never duplicate): activities, sensitive_data_access_log, documents, roles/role_permissions, leave_requests/leave_balances, work_tracking, salary_tracking, class_enrollment_overrides, kid_allergies, kid_medical_notes, kid_medication_plans, kid_medication_logs, kid_diet, kid_authorised_pickups, kid_emergency_contacts, kid_pickup_restrictions, kid_attendance.picked_up_by_*, class_menus.allergen_categories, and (after the foundations task) tenant_settings, notifications, parent_action_tokens.
- D4. Migrations are backward compatible: add + backfill → code switches → a separate DROP file I run later. Never put a DROP in the same file as other changes. Never drop before the code that stops using it is deployed.
- D5. No defaults on tenant_id or foreign-key id columns. New tenant_id columns are NOT NULL with FK to tenants(id).
- D6. Sensitive data (child health, incident health details, child-protection notes, payroll, staff criminal-record checks): own permission resource, excluded from default exports, every view/edit/export logged through the single sensitive-data helper into sensitive_data_access_log. Never send it to any LLM/AI call.
- D7. Never store Swiss AHV/AVS numbers for children or parents (Zod rejects the 756 + 10 digit format). users.personal_number is masked and permission-gated.
