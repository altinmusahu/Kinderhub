-- Health data (kids.allergy, kids.special) moves behind its own permission resource "health"
-- (lib/permissions/resources.ts), and every time it is shown a row is written to
-- sensitive_data_access_log (nFADP: sensitive personal data, read-audited).
--
-- Backfill keeps today's visibility so allergy information doesn't disappear from classrooms
-- on deploy; each Kita can then narrow it under Settings → Team & access:
--   Owner, Admin → full · Lead Teacher, Assistant → view · Staff → none
--   custom roles → view if they have any access to classes, else none
-- ON CONFLICT DO NOTHING: never overwrites a level someone already set. Safe to re-run.

insert into public.role_permissions (tenant_id, role_id, resource, level)
select r.tenant_id, r.id, 'health',
  case
    when r.is_system and r.name in ('Owner', 'Admin') then 'full'
    when r.is_system and r.name in ('Lead Teacher', 'Assistant') then 'view'
    when r.is_system then 'none'
    when coalesce((select rp.level from public.role_permissions rp
                   where rp.role_id = r.id and rp.resource = 'classes'), 'none') <> 'none' then 'view'
    else 'none'
  end
from public.roles r
on conflict (role_id, resource) do nothing;

create table if not exists public.sensitive_data_access_log (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  user_id uuid not null references public.users(id),
  resource text not null,          -- 'health' (validated with Zod)
  context text not null,           -- where it was shown, e.g. 'class_roster'
  subject_type text not null,      -- 'class' | 'kid'
  subject_id uuid not null,
  kid_ids uuid[] not null default '{}', -- children whose records were actually returned
  created_at timestamptz not null default now()
);

create index if not exists sensitive_data_access_log_tenant_created_idx
  on public.sensitive_data_access_log (tenant_id, created_at desc);
create index if not exists sensitive_data_access_log_tenant_kids_idx
  on public.sensitive_data_access_log using gin (kid_ids);
