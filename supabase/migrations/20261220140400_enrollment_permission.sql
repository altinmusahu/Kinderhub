-- New permission resource "enrollment" (lib/permissions/resources.ts): the enrollment pipeline
-- (/dashboard/enrollment, the class Waitlist tab), booking corrections and enrollment contracts.
-- It holds prospective families' contact details, so it is not tied to "families".
--
-- One row per role (every tenant):
--   Owner, Admin → full · Lead Teacher, Assistant, Staff → none · custom roles → their current
--   "families" level (own_only → none: the pipeline has no per-class ownership), so nobody who
--   manages families today loses access; each Kita adjusts it under Settings → Team & access.
-- ON CONFLICT DO NOTHING: never overwrites a level someone already set. Safe to re-run.

insert into public.role_permissions (tenant_id, role_id, resource, level)
select r.tenant_id, r.id, 'enrollment',
  case
    when r.is_system and (r.is_owner_role or r.name = 'Admin') then 'full'
    when r.is_system then 'none'
    else coalesce((select case when rp.level = 'own_only' then 'none' else rp.level end
                   from public.role_permissions rp
                   where rp.role_id = r.id and rp.resource = 'families'), 'none')
  end
from public.roles r
on conflict (role_id, resource) do nothing;
