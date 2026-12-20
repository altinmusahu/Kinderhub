-- Defaults that could put rows in the wrong tenant or point them at records that don't exist:
--  * documents.tenant_id defaulted to one fixed tenant (8c0785e5-…), so any insert that forgot
--    tenant_id landed in that tenant.
--  * locations.tenant_id and work_tracking.{tenant_id,user_id,department_id,responsible_user_id}
--    defaulted to gen_random_uuid(), i.e. ids that exist nowhere.
--  * locations.house_number / postal_code defaulted to the text 'NULL'.
-- Every insert in the app now sets these columns itself. Safe to re-run.

alter table public.documents alter column tenant_id drop default;
alter table public.locations alter column tenant_id drop default;
alter table public.work_tracking alter column tenant_id drop default;
alter table public.work_tracking alter column user_id drop default;
alter table public.work_tracking alter column department_id drop default;
alter table public.work_tracking alter column responsible_user_id drop default;

alter table public.locations alter column house_number set default null;
alter table public.locations alter column postal_code set default null;
update public.locations set house_number = null where house_number = 'NULL';
update public.locations set postal_code = null where postal_code = 'NULL';

-- Report rows the random defaults produced (not fixed here — see
-- 20261220100100_work_tracking_repair_and_tenant_fk.sql, run only after review).
do $$
declare r record;
begin
  for r in
    select w.id,
      not exists (select 1 from public.tenants t where t.id = w.tenant_id) as bad_tenant,
      not exists (select 1 from public.users u where u.id = w.user_id) as bad_user,
      (w.department_id is not null and not exists (select 1 from public.departments d where d.id = w.department_id)) as bad_department,
      (w.responsible_user_id is not null and not exists (select 1 from public.users u where u.id = w.responsible_user_id)) as bad_responsible
    from public.work_tracking w
  loop
    if r.bad_tenant or r.bad_user or r.bad_department or r.bad_responsible then
      raise notice 'work_tracking % orphan: tenant=% user=% department=% responsible_user=%',
        r.id, r.bad_tenant, r.bad_user, r.bad_department, r.bad_responsible;
    end if;
  end loop;
  for r in
    select l.id from public.locations l where not exists (select 1 from public.tenants t where t.id = l.tenant_id)
  loop
    raise notice 'locations % has a tenant_id that is not a tenant', r.id;
  end loop;
end $$;
