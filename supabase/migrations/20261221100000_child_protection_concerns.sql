-- Child protection (Kinderschutz): concerns about a child and their append-only history.
--
-- Deliberately separate: never in incidents, kid_medical_notes, documents or the "documents"
-- bucket. Attachments go to the private bucket "child-protection" (20261221100200).
-- Read and worked on only by the Owner and the leads in tenant_settings 'child_protection.leads'
-- (resource child_protection, lib/permissions/child-protection.ts). Any staff member can SUBMIT a
-- concern but never read one back. Every view / edit is logged in sensitive_data_access_log (D6).
--
--   concerns          the facts as submitted (immutable) + where the case stands (status, KESB).
--                     Never deleted: closing needs a reason. Category / status validated by Zod
--                     (lib/child-protection.ts) and by the checks below.
--   concern_entries   append-only: notes, consultations, meetings with the parents, decisions
--                     (monitor / talk_to_parents / report_to_kesb, with the reasoning), status
--                     changes. attachments = [{ path, name, mime, size }] in the private bucket.
--
-- kid_id has no ON DELETE action: a child with a concern can't be hard-deleted (records are kept).
-- Additive. Safe to re-run.

create table if not exists public.concerns (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  kid_id uuid not null references public.kids(id),
  observed_at timestamptz not null,
  observed_by uuid not null references public.users(id),
  category text not null,
  description text not null,
  child_statements text,
  actions_taken text,
  status text not null default 'open',
  kesb_reported_at date,
  kesb_reference text,
  closed_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint concerns_category_valid
    check (category in ('physical','emotional','neglect','sexual','domestic_situation','other')),
  constraint concerns_status_valid
    check (status in ('open','monitoring','discussed_with_parents','reported_to_kesb','closed')),
  constraint concerns_description_not_blank check (btrim(description) <> ''),
  constraint concerns_kesb_reported check (status <> 'reported_to_kesb' or kesb_reported_at is not null),
  constraint concerns_kesb_reference check (kesb_reference is null or kesb_reported_at is not null),
  constraint concerns_closed_reason check (status <> 'closed' or nullif(btrim(closed_reason), '') is not null)
);

create index if not exists concerns_tenant_status_idx on public.concerns (tenant_id, status, observed_at desc);
create index if not exists concerns_tenant_kid_idx on public.concerns (tenant_id, kid_id);

create table if not exists public.concern_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  concern_id uuid not null references public.concerns(id),
  entry_type text not null,
  occurred_at timestamptz not null,
  author_id uuid not null references public.users(id),
  body text not null,
  participants text,
  decision text,
  from_status text,
  to_status text,
  attachments jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint concern_entries_type_valid
    check (entry_type in ('note','consultation','parent_meeting','decision','status_change')),
  constraint concern_entries_body_not_blank check (btrim(body) <> ''),
  constraint concern_entries_decision
    check ((entry_type = 'decision') = (decision is not null)
       and (decision is null or decision in ('monitor','talk_to_parents','report_to_kesb'))),
  constraint concern_entries_attachments_array check (jsonb_typeof(attachments) = 'array')
);

create index if not exists concern_entries_concern_idx on public.concern_entries (tenant_id, concern_id, created_at);

-- Facts are immutable once submitted; a concern is never deleted.
create or replace function public.concerns_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Child-protection concerns are never deleted (close them with a reason)';
  end if;
  if new.tenant_id is distinct from old.tenant_id
     or new.kid_id is distinct from old.kid_id
     or new.observed_at is distinct from old.observed_at
     or new.observed_by is distinct from old.observed_by
     or new.category is distinct from old.category
     or new.description is distinct from old.description
     or new.child_statements is distinct from old.child_statements
     or new.actions_taken is distinct from old.actions_taken
     or new.created_at is distinct from old.created_at then
    raise exception 'The submitted facts of a concern are immutable (add a note instead)';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists concerns_guard on public.concerns;
create trigger concerns_guard before update or delete on public.concerns
for each row execute function public.concerns_guard();

-- History is append-only; an entry must belong to a concern of the same tenant.
create or replace function public.concern_entries_guard() returns trigger language plpgsql as $$
begin
  if tg_op <> 'INSERT' then
    raise exception 'Child-protection entries are append-only';
  end if;
  perform 1 from public.concerns c where c.id = new.concern_id and c.tenant_id = new.tenant_id;
  if not found then raise exception 'Concern not found in this organisation'; end if;
  new.created_at := now();
  return new;
end;
$$;
drop trigger if exists concern_entries_guard on public.concern_entries;
create trigger concern_entries_guard before insert or update or delete on public.concern_entries
for each row execute function public.concern_entries_guard();

-- TRUNCATE skips row triggers: nobody may truncate these tables.
create or replace function public.child_protection_no_truncate() returns trigger language plpgsql as $$
begin
  raise exception 'Child-protection records are never truncated';
end;
$$;
drop trigger if exists concerns_no_truncate on public.concerns;
create trigger concerns_no_truncate before truncate on public.concerns
for each statement execute function public.child_protection_no_truncate();
drop trigger if exists concern_entries_no_truncate on public.concern_entries;
create trigger concern_entries_no_truncate before truncate on public.concern_entries
for each statement execute function public.child_protection_no_truncate();

-- Only the server (service_role) touches these tables, and only in the ways the app needs.
revoke all on public.concerns, public.concern_entries from public, anon, authenticated;
revoke all on public.concerns, public.concern_entries from service_role;
grant select, insert, update on public.concerns to service_role;
grant select, insert on public.concern_entries to service_role;
