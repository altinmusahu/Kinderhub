-- New sensitive permission resource "incident_health" (lib/permissions/resources.ts, D6): the
-- health details of injury / illness / allergy_reaction / medication_error incidents. Every
-- view / edit / export is logged in sensitive_data_access_log; excluded from exports and AI.
--
-- One row per role (every tenant):
--   Owner, Admin → full · Lead Teacher, Assistant → own_only (incidents in their own classes) ·
--   Staff → none · custom roles → their current "incidents" level, so nobody loses what they
--   can see today; each Kita narrows it under Settings → Team & access.
-- ON CONFLICT DO NOTHING: never overwrites a level someone already set. Safe to re-run.

insert into public.role_permissions (tenant_id, role_id, resource, level)
select r.tenant_id, r.id, 'incident_health',
  case
    when r.is_system and (r.is_owner_role or r.name = 'Admin') then 'full'
    when r.is_system and r.name in ('Lead Teacher', 'Assistant') then 'own_only'
    when r.is_system then 'none'
    else coalesce((select rp.level from public.role_permissions rp
                   where rp.role_id = r.id and rp.resource = 'incidents'), 'none')
  end
from public.roles r
on conflict (role_id, resource) do nothing;
