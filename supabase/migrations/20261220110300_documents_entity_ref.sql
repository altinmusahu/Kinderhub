-- documents.entity_type / entity_id: attach MANY files to one record (incidents, compliance,
-- subsidies…) without a new per-module FK column on documents. A record with ONE file keeps a
-- *_document_id FK on its own table instead (like kid_medication_plans.authorisation_doc_id).
-- entity_type is validated with Zod (DOCUMENT_ENTITY_TYPES); both columns are set or both null.
-- No FK on entity_id (it points into different tables). Additive. Safe to re-run.

alter table public.documents add column if not exists entity_type text;
alter table public.documents add column if not exists entity_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'documents_entity_ref_pair') then
    alter table public.documents add constraint documents_entity_ref_pair
      check ((entity_type is null) = (entity_id is null));
  end if;
end $$;

create index if not exists documents_tenant_entity_idx
  on public.documents (tenant_id, entity_type, entity_id) where entity_id is not null;
