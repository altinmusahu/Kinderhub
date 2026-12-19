-- Child health data gets its own permission resource "kid_health" (lib/permissions/resources.ts),
-- replacing the interim "health" key from 20261219110100. Existing levels carry over; then the
-- system roles still on the old defaults move to the new ones:
--   Owner, Admin → full · Lead Teacher → own_only (view + edit, own classes) ·
--   Assistant → view (only children in classes they can open) · Staff → none
-- A level someone already changed is left alone. Safe to re-run.

insert into public.role_permissions (tenant_id, role_id, resource, level)
select tenant_id, role_id, 'kid_health', level
from public.role_permissions
where resource = 'health'
on conflict (role_id, resource) do nothing;

delete from public.role_permissions where resource = 'health';

-- Roles created after 20261219110100 (or without a row for any other reason).
insert into public.role_permissions (tenant_id, role_id, resource, level)
select r.tenant_id, r.id, 'kid_health',
  case
    when r.is_system and r.name in ('Owner', 'Admin') then 'full'
    when r.is_system and r.name = 'Lead Teacher' then 'own_only'
    when r.is_system and r.name = 'Assistant' then 'view'
    when r.is_system then 'none'
    when coalesce((select rp.level from public.role_permissions rp
                   where rp.role_id = r.id and rp.resource = 'classes'), 'none') <> 'none' then 'view'
    else 'none'
  end
from public.roles r
on conflict (role_id, resource) do nothing;

update public.role_permissions rp
set level = 'own_only'
from public.roles r
where r.id = rp.role_id and r.is_system and r.name = 'Lead Teacher'
  and rp.resource = 'kid_health' and rp.level = 'view';
