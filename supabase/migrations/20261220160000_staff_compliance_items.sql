-- staff_compliance_items: one dated check per row (diploma, first-aid course, criminal-record
-- extract, food hygiene, work permit…) for a staff member. Renewing = a new row of the same type;
-- the latest row of a type counts. type / result are validated with Zod (STAFF_CHECK_TYPES,
-- CRIMINAL_RECORD_RESULTS), not Postgres enums.
--
-- Sensitive (D6): permission resource "staff_checks"; every view / edit / export is logged in
-- sensitive_data_access_log (user_ids); never exported by default, never sent to AI.
-- Files: documents with entity_type 'staff_compliance' and no user subject, EXCEPT the two
-- criminal-record types, which store only checked (verified_by/at), date (issued_on), result and
-- next due (expires_on) — no file, no notes (enforced here too).
-- Additive. Safe to re-run.

create table if not exists public.staff_compliance_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  user_id uuid not null references public.users(id) on delete cascade,
  type text not null,
  title text not null,
  issued_on date not null,
  expires_on date,
  verified_by uuid references public.users(id) on delete set null,
  verified_at timestamptz,
  result text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint staff_compliance_items_dates check (expires_on is null or expires_on >= issued_on),
  constraint staff_compliance_items_verified check (verified_by is null or verified_at is not null),
  constraint staff_compliance_items_criminal_no_notes
    check (type not in ('criminal_record_extract', 'special_criminal_record_extract') or notes is null),
  constraint staff_compliance_items_result_only_criminal
    check (result is null or type in ('criminal_record_extract', 'special_criminal_record_extract'))
);

create index if not exists staff_compliance_items_tenant_user_idx
  on public.staff_compliance_items (tenant_id, user_id, type, issued_on desc);
create index if not exists staff_compliance_items_tenant_expiry_idx
  on public.staff_compliance_items (tenant_id, expires_on) where expires_on is not null;
