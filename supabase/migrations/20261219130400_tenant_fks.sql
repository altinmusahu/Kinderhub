-- tenant_id → tenants(id) on every tenant table that lacks it. A table is skipped (with a NOTICE)
-- if any row's tenant_id isn't a tenant; fix those rows and re-run. On live, work_tracking is
-- skipped: 5 rows got random tenant ids from the old gen_random_uuid() default.
-- roles / role_permissions cascade so TenantService.create() can still roll back a half-seeded
-- tenant; every other table blocks deleting a tenant that still has data. Safe to re-run.

do $$
declare
  t text;
  cascade_tables text[] := array['roles', 'role_permissions'];
  bad bigint;
  cname text;
begin
  foreach t in array array[
    'families', 'parents', 'kids', 'documents', 'locations', 'departments', 'work_tracking',
    'waitlists', 'incidents', 'kid_attendance', 'contracts', 'contract_templates', 'class_menus',
    'class_events', 'class_rules', 'class_hub_posts', 'class_curriculum', 'class_curriculum_items',
    'class_checklist_items', 'currency', 'roles', 'role_permissions', 'leave_requests',
    'leave_balances', 'food_supplies'
  ] loop
    if to_regclass('public.' || t) is null then
      raise notice 'skip %: table does not exist', t;
      continue;
    end if;
    if exists (
      select 1 from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
      where c.conrelid = ('public.' || t)::regclass and c.contype = 'f'
        and c.confrelid = 'public.tenants'::regclass and a.attname = 'tenant_id'
    ) then
      continue; -- already has it
    end if;
    execute format('select count(*) from public.%I x where x.tenant_id is not null and not exists (select 1 from public.tenants tt where tt.id = x.tenant_id)', t) into bad;
    if bad > 0 then
      raise notice 'skip %: % row(s) with a tenant_id that is not a tenant', t, bad;
      continue;
    end if;
    cname := t || '_tenant_id_fkey';
    execute format('alter table public.%I add constraint %I foreign key (tenant_id) references public.tenants(id)%s',
      t, cname, case when t = any (cascade_tables) then ' on delete cascade' else '' end);
    raise notice 'added %', cname;
  end loop;
end $$;
