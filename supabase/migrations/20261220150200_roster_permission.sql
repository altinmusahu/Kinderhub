-- New permission resource "roster" (lib/permissions/resources.ts): the weekly staff roster
-- (staff_shifts), the ratio rules editor (also needs settings:edit) and the monthly ratio
-- compliance report. The live ratio on a class page only needs classes:view.
--
-- One row per role (every tenant):
--   Owner, Admin → full · Lead Teacher, Assistant, Staff → view (everyone can see when they work)
--   custom roles → their current "staff" level, own_only → view (the roster has no per-person
--   ownership; seeing colleagues' shift times is needed to read it).
-- ON CONFLICT DO NOTHING: never overwrites a level someone already set. Safe to re-run.

insert into public.role_permissions (tenant_id, role_id, resource, level)
select r.tenant_id, r.id, 'roster',
  case
    when r.is_system and (r.is_owner_role or r.name = 'Admin') then 'full'
    when r.is_system then 'view'
    else coalesce((select case when rp.level = 'own_only' then 'view' else rp.level end
                   from public.role_permissions rp
                   where rp.role_id = r.id and rp.resource = 'staff'), 'none')
  end
from public.roles r
on conflict (role_id, resource) do nothing;
