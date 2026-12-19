-- REPAIR — review before running; not a migration. Run once by hand (Supabase SQL editor).
--
-- POST /api/users/:id/work-tracking used to insert without tenant_id, so the old
-- gen_random_uuid() defaults gave those rows a tenant_id and responsible_user_id that exist
-- nowhere (5 rows on live, 19 Dec 2026). This moves each such row into its staff member's tenant
-- and clears the dangling responsible user. A department from another tenant is cleared too.
-- Afterwards, re-run 20261219130400_tenant_fks.sql to add the work_tracking foreign key.

begin;

-- 1. Preview: what will change.
select w.id, w.tenant_id as old_tenant, u.tenant_id as new_tenant,
       w.responsible_user_id, w.department_id, d.tenant_id as department_tenant
from public.work_tracking w
join public.users u on u.id = w.user_id
left join public.departments d on d.id = w.department_id
where not exists (select 1 from public.tenants t where t.id = w.tenant_id);

-- 2. Repair.
update public.work_tracking w
set tenant_id = u.tenant_id
from public.users u
where u.id = w.user_id
  and not exists (select 1 from public.tenants t where t.id = w.tenant_id);

update public.work_tracking w
set responsible_user_id = null
where responsible_user_id is not null
  and not exists (select 1 from public.users u where u.id = w.responsible_user_id and u.tenant_id = w.tenant_id);

update public.work_tracking w
set department_id = null
where department_id is not null
  and not exists (select 1 from public.departments d where d.id = w.department_id and d.tenant_id = w.tenant_id);

-- 3. Rows still not repairable (staff member deleted) — handle by hand.
select w.id from public.work_tracking w
where not exists (select 1 from public.tenants t where t.id = w.tenant_id);

commit; -- or rollback; after looking at the preview
