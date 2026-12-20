-- incidents: workflow columns for the report → review → parent notified → acknowledged → closed
-- flow (IncidentsService). Extends the existing table; no new incidents table. Additive and
-- backward compatible: the old code keeps working (every new column is nullable or has a default).
--
--   class_id                  FK classes, backfilled from the child's current class
--   occurred_at               backfilled from created_at (a date → midnight), then NOT NULL default now()
--   location_text, first_aid_given, witnesses_text, follow_up_notes   free text
--   reviewed_by / reviewed_at          lead teacher or admin who reviewed it
--   notified_method           in_person | phone | app | email (Zod)
--   parent_ack_at / parent_ack_by_parent_id / parent_ack_comment     set via /p/<token>
--   follow_up_needed          bool, default false
--   status                    draft | submitted | reviewed | acknowledged | closed (Zod), default 'submitted'
--   updated_at
-- notified_at becomes nullable: it means "a parent was notified", so it is cleared where
-- parent_notified is not true (the old form always filled it in).
--
-- STEP 1 — PREVIEW (run on its own; changes nothing).
--   incidents_without_class: no class after the backfill (the child has none) — shown only on
--     the child's profile. notified_at_to_clear: rows whose notified_at will be emptied.

select count(*) as incidents,
       count(*) filter (where k.class_id is null) as incidents_without_class,
       count(*) filter (where i.parent_notified is not true and i.notified_at is not null) as notified_at_to_clear
from public.incidents i
left join public.kids k on k.id = i.kid_id and k.tenant_id = i.tenant_id;

-- STEP 2 — run the whole file. Safe to re-run.

begin;

alter table public.incidents add column if not exists class_id uuid;
alter table public.incidents add column if not exists occurred_at timestamptz;
alter table public.incidents add column if not exists location_text text;
alter table public.incidents add column if not exists first_aid_given text;
alter table public.incidents add column if not exists witnesses_text text;
alter table public.incidents add column if not exists reviewed_by uuid;
alter table public.incidents add column if not exists reviewed_at timestamptz;
alter table public.incidents add column if not exists notified_method text;
alter table public.incidents add column if not exists parent_ack_at timestamptz;
alter table public.incidents add column if not exists parent_ack_by_parent_id uuid;
alter table public.incidents add column if not exists parent_ack_comment text;
alter table public.incidents add column if not exists follow_up_needed boolean not null default false;
alter table public.incidents add column if not exists follow_up_notes text;
alter table public.incidents add column if not exists status text not null default 'submitted';
alter table public.incidents add column if not exists updated_at timestamptz;

-- Foreign keys. on delete set null: an incident is a record that outlives a deleted class,
-- staff account or guardian.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'incidents_class_id_fkey') then
    alter table public.incidents add constraint incidents_class_id_fkey
      foreign key (class_id) references public.classes(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'incidents_reviewed_by_fkey') then
    alter table public.incidents add constraint incidents_reviewed_by_fkey
      foreign key (reviewed_by) references public.users(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'incidents_parent_ack_by_parent_id_fkey') then
    alter table public.incidents add constraint incidents_parent_ack_by_parent_id_fkey
      foreign key (parent_ack_by_parent_id) references public.parents(id) on delete set null;
  end if;
end $$;

-- Backfill.
update public.incidents i
set class_id = k.class_id
from public.kids k
where i.class_id is null and k.id = i.kid_id and k.tenant_id = i.tenant_id and k.class_id is not null;

update public.incidents set occurred_at = created_at::timestamptz where occurred_at is null;
alter table public.incidents alter column occurred_at set default now();
alter table public.incidents alter column occurred_at set not null;

update public.incidents set updated_at = created_at::timestamptz where updated_at is null;
alter table public.incidents alter column updated_at set default now();

alter table public.incidents alter column notified_at drop not null;
update public.incidents set notified_at = null where parent_notified is not true and notified_at is not null;

create index if not exists incidents_tenant_class_occurred_idx on public.incidents (tenant_id, class_id, occurred_at desc);
create index if not exists incidents_tenant_kid_occurred_idx on public.incidents (tenant_id, kid_id, occurred_at desc);

commit;
