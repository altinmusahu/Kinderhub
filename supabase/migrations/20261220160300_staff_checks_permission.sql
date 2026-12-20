-- New sensitive permission resource "staff_checks" (lib/permissions/resources.ts, D6): staff
-- compliance items (diplomas, first aid, criminal-record checks…), the compliance overview and
-- the new-hire report. Every view / edit / export is logged in sensitive_data_access_log.
--
-- One row per role (every tenant): Owner, Admin → full · every other role → none (each Kita can
-- grant view / edit under Settings → Team & access). "Own only" is not offered: it would let
-- staff edit their own criminal-record checks.
-- ON CONFLICT DO NOTHING: never overwrites a level someone already set. Safe to re-run.

insert into public.role_permissions (tenant_id, role_id, resource, level)
select r.tenant_id, r.id, 'staff_checks',
  case when r.is_system and (r.is_owner_role or r.name = 'Admin') then 'full' else 'none' end
from public.roles r
on conflict (role_id, resource) do nothing;
