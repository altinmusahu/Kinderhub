-- Decisions are permanent. Corrections and withdrawals are new decisions.
create table if not exists public.kid_consents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  kid_id uuid not null references public.kids(id),
  purpose_key text not null,
  purpose_version integer not null check (purpose_version > 0),
  status text not null check (status in ('granted','denied','withdrawn')),
  given_by_parent_id uuid not null references public.parents(id),
  method text not null check (method in ('paper','link','contract')),
  language text not null,
  document_id uuid references public.documents(id),
  created_at timestamptz not null default clock_timestamp(),
  sequence_no bigint generated always as identity,
  check (document_id is null or method = 'paper')
);
create index if not exists kid_consents_latest_idx on public.kid_consents
  (tenant_id, kid_id, purpose_key, created_at desc, sequence_no desc);

create or replace view public.current_kid_consents as
  select distinct on (tenant_id, kid_id, purpose_key) *
  from public.kid_consents
  order by tenant_id, kid_id, purpose_key, created_at desc, sequence_no desc;

revoke all on public.kid_consents, public.current_kid_consents from public, anon, authenticated;
grant select, insert on public.kid_consents to service_role;
grant select on public.current_kid_consents to service_role;

-- Serialize decisions with changes to the wording, custody, class and photo tags.
create or replace function public.check_kid_consent() returns trigger language plpgsql as $$
declare
  catalog jsonb;
  current_purpose jsonb;
begin
  if tg_op <> 'INSERT' then
    raise exception 'Child consent records are append-only';
  end if;
  select value into catalog from public.tenant_settings
    where tenant_id = new.tenant_id and key = 'consent.purposes' for share;
  select p into current_purpose from jsonb_array_elements(catalog) p
    where p->>'key' = new.purpose_key order by (p->>'version')::int desc limit 1;
  if (current_purpose->>'version')::int is distinct from new.purpose_version
      or nullif(current_purpose->'text'->>new.language, '') is null then
    raise exception 'Consent wording changed' using errcode = 'P1001';
  end if;
  perform 1 from public.kids k join public.parents p
    on p.family_id = k.family_id and p.tenant_id = k.tenant_id
    where k.tenant_id = new.tenant_id and k.id = new.kid_id and p.id = new.given_by_parent_id
      and p.is_active is not false and p.has_legal_custody is not false
    for update of k for share of p;
  if not found then raise exception 'Invalid guardian' using errcode = 'P1002'; end if;
  if new.document_id is not null then
    perform 1 from public.documents where id = new.document_id and tenant_id = new.tenant_id
      and kid_id = new.kid_id and category = 'consent' for share;
    if not found then raise exception 'Invalid consent document' using errcode = 'P1003'; end if;
  end if;
  new.created_at := clock_timestamp();
  return new;
end;
$$;
create or replace trigger check_kid_consent before insert or update or delete on public.kid_consents
for each row execute function public.check_kid_consent();

alter table public.class_hub_posts add column if not exists tagged_kid_ids uuid[] not null default '{}';
alter table public.class_events add column if not exists requires_consent_purpose text;

-- Recheck under lock at write time, even if a withdrawal raced the server's check.
create or replace function public.check_class_photo_tags() returns trigger language plpgsql as $$
declare
  kid uuid;
  catalog jsonb;
  version_now integer;
begin
  if cardinality(new.tagged_kid_ids) = 0 then return new; end if;
  select value into catalog from public.tenant_settings
    where tenant_id = new.tenant_id and key = 'consent.purposes' for share;
  select max((p->>'version')::int) into version_now from jsonb_array_elements(catalog) p
    where p->>'key' = 'photos_internal_app';
  for kid in select distinct unnest(new.tagged_kid_ids) order by 1 loop
    perform 1 from public.kids where tenant_id = new.tenant_id and id = kid and class_id = new.class_id for share;
    if not found or not exists (
      select 1 from public.current_kid_consents c where c.tenant_id = new.tenant_id
        and c.kid_id = kid and c.purpose_key = 'photos_internal_app'
        and c.status = 'granted' and c.purpose_version = version_now
    ) then raise exception 'Missing class photo consent' using errcode = 'P1004'; end if;
  end loop;
  return new;
end;
$$;
create or replace trigger check_class_photo_tags before insert or update on public.class_hub_posts
for each row execute function public.check_class_photo_tags();
