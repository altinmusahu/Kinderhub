-- work_tracking: repair the rows with made-up ids, then add tenant_id → tenants(id).
-- Replaces scripts/repair-work-tracking.sql (never run; now removed).
--
-- Why: POST /api/users/:id/work-tracking used to insert without tenant_id, so the old
-- gen_random_uuid() defaults (dropped in 20261219130300) gave those rows a tenant_id and a
-- responsible_user_id that exist nowhere: 5 rows on live (19/12/2026). 20261219130400_tenant_fks.sql
-- therefore skipped work_tracking. The route is fixed.
--
-- STEP 1 — PREVIEW. Run the SELECT below on its own first (highlight it in the SQL editor).
-- Expected: the 5 rows. One row per work_tracking row this file changes:
--   new_tenant                 the staff member's tenant the row moves to (null = staff member is
--                              gone: the file stops with an error and changes nothing)
--   clear_responsible_user     responsible_user_id is set to null (no such user in that tenant)
--   clear_department           department_id is set to null (no such department in that tenant)
-- The SELECT changes nothing, so it is harmless when the whole file runs.

with target as (
  select w.id,
         w.user_id,
         w.tenant_id as old_tenant,
         case when exists (select 1 from public.tenants t where t.id = w.tenant_id) then w.tenant_id else u.tenant_id end as new_tenant,
         w.responsible_user_id,
         w.department_id,
         not exists (select 1 from public.tenants t where t.id = w.tenant_id) as moves_tenant
  from public.work_tracking w
  left join public.users u on u.id = w.user_id
)
select x.id, x.user_id, x.old_tenant, x.new_tenant, x.moves_tenant,
       x.responsible_user_id,
       (x.responsible_user_id is not null and not exists (
          select 1 from public.users ru where ru.id = x.responsible_user_id and ru.tenant_id = x.new_tenant)) as clear_responsible_user,
       x.department_id,
       (x.department_id is not null and not exists (
          select 1 from public.departments d where d.id = x.department_id and d.tenant_id = x.new_tenant)) as clear_department
from target x
where x.moves_tenant
   or (x.responsible_user_id is not null and not exists (
          select 1 from public.users ru where ru.id = x.responsible_user_id and ru.tenant_id = x.new_tenant))
   or (x.department_id is not null and not exists (
          select 1 from public.departments d where d.id = x.department_id and d.tenant_id = x.new_tenant))
order by x.id;

-- STEP 2 — run the whole file. One transaction: if any row can't be repaired (its staff member no
-- longer exists) it raises an error and nothing is changed. Safe to re-run (a second run finds
-- nothing to repair and only checks the FK).

begin;

-- Rows whose staff member is gone can't be placed in a tenant: stop before changing anything.
do $$
declare r record; n int := 0;
begin
  for r in
    select w.id from public.work_tracking w
    where not exists (select 1 from public.tenants t where t.id = w.tenant_id)
      and not exists (select 1 from public.users u where u.id = w.user_id)
  loop
    raise notice 'work_tracking % : tenant_id is not a tenant and user_id is not a user', r.id;
    n := n + 1;
  end loop;
  if n > 0 then
    raise exception 'work_tracking: % row(s) cannot be repaired (staff member deleted) — handle them by hand, then re-run', n;
  end if;
end $$;

-- 1. Move each orphan row into its staff member's tenant.
update public.work_tracking w
set tenant_id = u.tenant_id
from public.users u
where u.id = w.user_id
  and not exists (select 1 from public.tenants t where t.id = w.tenant_id);

-- 2. A responsible user that doesn't exist in the row's tenant is cleared (column is nullable).
update public.work_tracking w
set responsible_user_id = null
where w.responsible_user_id is not null
  and not exists (select 1 from public.users u where u.id = w.responsible_user_id and u.tenant_id = w.tenant_id);

-- 3. A department that doesn't exist in the row's tenant is cleared (column is nullable).
update public.work_tracking w
set department_id = null
where w.department_id is not null
  and not exists (select 1 from public.departments d where d.id = w.department_id and d.tenant_id = w.tenant_id);

-- 4. Tenant FK (plain, no cascade, like 20261219130400) and NOT NULL.
do $$
declare bad bigint; nulls bigint;
begin
  select count(*) into bad from public.work_tracking w
  where w.tenant_id is not null and not exists (select 1 from public.tenants t where t.id = w.tenant_id);
  if bad > 0 then
    raise exception 'work_tracking: % row(s) still have a tenant_id that is not a tenant', bad;
  end if;

  if not exists (
    select 1 from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.conrelid = 'public.work_tracking'::regclass and c.contype = 'f'
      and c.confrelid = 'public.tenants'::regclass and a.attname = 'tenant_id'
  ) then
    alter table public.work_tracking add constraint work_tracking_tenant_id_fkey
      foreign key (tenant_id) references public.tenants(id);
    raise notice 'added work_tracking_tenant_id_fkey';
  end if;

  select count(*) into nulls from public.work_tracking where tenant_id is null;
  if nulls > 0 then
    raise notice 'work_tracking: % row(s) with tenant_id null — NOT NULL not set', nulls;
  else
    alter table public.work_tracking alter column tenant_id set not null;
  end if;
end $$;

commit;
