-- Permission resource "child_protection" (lib/permissions/resources.ts). No role inherits it:
-- access is the Owner + the users listed in tenant_settings 'child_protection.leads', resolved in
-- code (lib/permissions/child-protection.ts), never from role_permissions.
--
-- 1. One row per role (every tenant) at 'none', like every other resource has its row.
-- 2. A check so no role can ever hold anything else for it (not the Owner role, not Admin, not a
--    custom role), whatever the API or a hand-written SQL statement tries.
-- Safe to re-run.

-- Any stray row (none expected) goes back to 'none' before the check is added.
update public.role_permissions set level = 'none'
where resource = 'child_protection' and level <> 'none';

insert into public.role_permissions (tenant_id, role_id, resource, level)
select r.tenant_id, r.id, 'child_protection', 'none'
from public.roles r
on conflict (role_id, resource) do nothing;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'role_permissions_child_protection_none') then
    alter table public.role_permissions add constraint role_permissions_child_protection_none
      check (resource <> 'child_protection' or level = 'none');
  end if;
end $$;
