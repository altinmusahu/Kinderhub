-- activities.tenant_id → tenants(id). activities was not in 20261219130400_tenant_fks.sql, so a row
-- can carry a tenant_id that is no tenant. logActivity() always sets tenant_id from the session.
--
-- STEP 1 — PREVIEW. Run the SELECT below on its own first (highlight it in the SQL editor) and
-- look at the rows. Expected: none. bad_tenant rows block the FK; null_tenant rows only block
-- NOT NULL. executor_tenant shows where the row most likely belongs, if its executor still exists.
-- The SELECT changes nothing, so it is harmless when the whole file runs.

select a.id, a.tenant_id, a.executor_id, u.tenant_id as executor_tenant, a.entity_type, a.created_at,
       case when a.tenant_id is null then 'null_tenant' else 'bad_tenant' end as problem
from public.activities a
left join public.users u on u.id = a.executor_id
where a.tenant_id is null
   or not exists (select 1 from public.tenants t where t.id = a.tenant_id)
order by a.created_at;

-- STEP 2 — run the whole file. It stops with an error, and changes nothing, if any row has a
-- tenant_id that is not a tenant. Fix or delete those rows by hand, then run it again.
-- Plain FK (no cascade), like the other tenant tables: deleting a tenant with activity rows is
-- blocked. The signup rollback (TenantService.create) deletes the tenant before any activity is
-- logged, so it is not affected. Safe to re-run.

begin;

do $$
declare bad bigint; nulls bigint;
begin
  select count(*) into bad from public.activities a
  where a.tenant_id is not null and not exists (select 1 from public.tenants t where t.id = a.tenant_id);
  if bad > 0 then
    raise exception 'activities: % row(s) with a tenant_id that is not a tenant — see the STEP 1 SELECT', bad;
  end if;

  if not exists (
    select 1 from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.conrelid = 'public.activities'::regclass and c.contype = 'f'
      and c.confrelid = 'public.tenants'::regclass and a.attname = 'tenant_id'
  ) then
    alter table public.activities add constraint activities_tenant_id_fkey
      foreign key (tenant_id) references public.tenants(id);
    raise notice 'added activities_tenant_id_fkey';
  end if;

  select count(*) into nulls from public.activities where tenant_id is null;
  if nulls > 0 then
    raise notice 'activities: % row(s) with tenant_id null — NOT NULL not set; fix them and re-run', nulls;
  else
    alter table public.activities alter column tenant_id set not null;
  end if;
end $$;

commit;
