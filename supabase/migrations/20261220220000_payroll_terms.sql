-- Payroll settings for an employment record. No salary history is rewritten.
-- Counts refer to allowances claimed, not a list of children or their identifiers.
begin;
set local lock_timeout = '5s';

alter table public.work_tracking
  add column if not exists thirteenth_salary boolean not null default false,
  add column if not exists withholding_tax boolean not null default false,
  add column if not exists withholding_canton text,
  add column if not exists withholding_code text,
  add column if not exists children_allowances integer not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conrelid = 'public.work_tracking'::regclass
      and conname = 'work_tracking_payroll_terms'
  ) then
    alter table public.work_tracking add constraint work_tracking_payroll_terms check (
      children_allowances >= 0
      and (not withholding_tax or (
        withholding_canton is not null and withholding_canton ~ '^[A-Z]{2}$'
        and withholding_code is not null and btrim(withholding_code) <> ''
      ))
    );
  end if;
end $$;

-- Example only. No legal rates are supplied. The tenant must review and confirm
-- each year separately. Percentage inputs are in basis points (100 = 1%).
-- Use the same unconfirmed template for new tenants and later years.
-- Withholding entries use {canton, code, rate_bp}.
-- Child allowances are in CHF minor units per child per month.
insert into public.tenant_settings (tenant_id, key, value)
select id, 'payroll.rates.' || to_char(now() at time zone 'Europe/Zurich', 'YYYY'),
  '{"confirmed":false,"ahv_bp":0,"alv_bp":0,"bvg_bp":0,"nbu_bp":0,
    "child_allowance_minor":0,"withholding":[]}'::jsonb
from public.tenants
on conflict (tenant_id, key) do nothing;

-- Management permission only. An employee's own approved payslips are served
-- independently, by authenticated user id within their tenant.
insert into public.role_permissions (tenant_id, role_id, resource, level)
select r.tenant_id, r.id, 'payroll',
  case when r.is_system and (r.is_owner_role or r.name = 'Admin') then 'full' else 'none' end
from public.roles r
on conflict (role_id, resource) do nothing;

commit;
