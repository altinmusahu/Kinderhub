-- Activities could only be listed per tenant: `activity` is a rendered sentence with no link to
-- the record it is about. Add the entity the row is about, so a detail page (e.g. the family
-- Activity tab) can list only the rows for its own records (ActivitiesRepository.findByEntityIds).
-- Older rows keep NULLs and only appear in the tenant-wide feed; they can't be backfilled
-- reliably from the free text.

alter table public.activities add column if not exists entity_type text;
alter table public.activities add column if not exists entity_id uuid;

create index if not exists activities_tenant_entity_idx
  on public.activities (tenant_id, entity_id, created_at desc)
  where entity_id is not null;
