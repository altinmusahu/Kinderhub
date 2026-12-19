-- classes had no tenant_id, so every class query (list, detail, sidebar count, search, the
-- enrollment checks) returned all tenants' classes. Add it and backfill from the class's lead
-- teacher, then its assistant, then its location. Classes that can't be attributed are reported
-- with RAISE NOTICE and left NULL — the app filters by tenant_id, so they stop being visible to
-- anyone until fixed by hand. NOT NULL is only set once every class has a tenant.
-- Also backfills documents.tenant_id for family documents uploaded before the family-documents
-- route set it. Safe to re-run.

alter table public.classes add column if not exists tenant_id uuid references public.tenants(id);

update public.classes c
set tenant_id = coalesce(
  (select u.tenant_id from public.users u where u.id = c.lead_user_id),
  (select u.tenant_id from public.users u where u.id = c.assistant_user_id),
  (select l.tenant_id from public.locations l where l.id = c.location_id)
)
where c.tenant_id is null;

do $$
declare
  r record;
  missing integer := 0;
begin
  for r in select id, name from public.classes where tenant_id is null loop
    missing := missing + 1;
    raise notice 'classes.tenant_id could not be derived — set it by hand: class_id=% name=%', r.id, r.name;
  end loop;
  if missing = 0 then
    alter table public.classes alter column tenant_id set not null;
    raise notice 'classes.tenant_id backfilled for every class; column set NOT NULL';
  else
    raise notice '% class(es) without tenant_id; column left nullable', missing;
  end if;
end $$;

create index if not exists classes_tenant_idx on public.classes (tenant_id, name);

-- Family documents uploaded via /api/families/:id/documents were inserted without tenant_id.
update public.documents d
set tenant_id = f.tenant_id
from public.families f
where d.tenant_id is null and d.family_id = f.id;
