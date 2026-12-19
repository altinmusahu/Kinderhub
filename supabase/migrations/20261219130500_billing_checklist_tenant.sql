-- billing and family_checklist_progress had no tenant_id. Add it, fill it from the family / the
-- child, then make it NOT NULL with a foreign key. Rows whose family / child is gone are reported
-- and the column stays nullable until they're fixed. Safe to re-run.

alter table public.billing add column if not exists tenant_id uuid;
alter table public.family_checklist_progress add column if not exists tenant_id uuid;

update public.billing b set tenant_id = f.tenant_id
from public.families f where f.id = b.family_id and b.tenant_id is null;

update public.family_checklist_progress p set tenant_id = k.tenant_id
from public.kids k where k.id = p.kid_id and p.tenant_id is null;

do $$
declare
  t text;
  missing bigint;
begin
  foreach t in array array['billing', 'family_checklist_progress'] loop
    execute format('select count(*) from public.%I where tenant_id is null', t) into missing;
    if missing > 0 then
      raise notice '%: % row(s) without tenant_id (family/child missing); column left nullable', t, missing;
    else
      execute format('alter table public.%I alter column tenant_id set not null', t);
    end if;
    if not exists (select 1 from pg_constraint where conname = t || '_tenant_id_fkey') then
      execute format('alter table public.%I add constraint %I foreign key (tenant_id) references public.tenants(id)', t, t || '_tenant_id_fkey');
    end if;
  end loop;
end $$;

create index if not exists billing_tenant_family_idx on public.billing (tenant_id, family_id);
create index if not exists family_checklist_progress_tenant_kid_idx on public.family_checklist_progress (tenant_id, kid_id);
