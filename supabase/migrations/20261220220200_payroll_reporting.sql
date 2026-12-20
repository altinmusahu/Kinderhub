-- Read-only inputs for the payroll service. These functions run with the
-- caller's privileges. The server must enforce payroll permissions and use
-- SensitiveAccessService.record() for views, edits and exports (D6).
begin;
set local lock_timeout = '5s';

-- Monthly equivalent before allowances, adjustments and deductions.
-- salary_tracking has no tenant_id. Scope both the employee and currency.
-- Use the effective date for historical runs. A later increase marks the
-- previous row inactive even when it was valid in the requested month.
-- No hours are inferred from shifts or employment_percentage.
create or replace function public.payroll_salary_basis(
  p_tenant_id uuid, p_user_id uuid, p_period_month date, p_hours numeric default null
) returns table (
  salary_id uuid, effective_date date, pay_period text, currency_id uuid, base_minor integer
)
language plpgsql stable security invoker set search_path = pg_catalog, public
as $$
declare
  salary_row public.salary_tracking%rowtype;
  month_number integer;
  amount numeric;
begin
  if p_period_month is null or extract(day from p_period_month) <> 1 then
    raise exception 'Use the first day of the payroll month';
  end if;
  select s.* into salary_row
  from public.salary_tracking s
  join public.users u on u.id = s.user_id and u.tenant_id = p_tenant_id
  where s.user_id = p_user_id and s.date < p_period_month + interval '1 month'
  order by s.date desc, s.is_active desc nulls last, s.id
  limit 1;
  if not found then return; end if;
  if not exists (
    select 1 from public.currency c
    where c.id = salary_row.currency_id and c.tenant_id = p_tenant_id
  ) then
    raise exception 'Salary currency is unavailable for this tenant';
  end if;
  if salary_row.salary is null or salary_row.salary < 0 then
    raise exception 'Invalid salary amount';
  end if;
  amount := salary_row.salary * 100;
  case salary_row.pay_period
    when 'monthly' then base_minor := round(amount);
    when 'hourly' then
      if p_hours is null or p_hours < 0 then
        raise exception 'Provide paid hours for an hourly salary';
      end if;
      base_minor := round(amount * p_hours);
    when 'yearly' then
      -- Distribute rounding differences so twelve months at a constant
      -- annual salary add up to the exact annual amount in minor units.
      month_number := extract(month from p_period_month);
      base_minor := round(amount * month_number / 12)
                  - round(amount * (month_number - 1) / 12);
    else
      raise exception 'Unknown salary pay period';
  end case;
  salary_id := salary_row.id;
  effective_date := salary_row.date;
  pay_period := salary_row.pay_period;
  currency_id := salary_row.currency_id;
  return next;
end;
$$;

-- Salary-certificate source data only. Keep separate totals per currency,
-- aggregate signed components and never multiply gross/net by the line count.
create or replace function public.payroll_annual_totals(p_tenant_id uuid, p_year integer)
returns table (
  user_id uuid, currency_id uuid, months_paid bigint, gross_minor bigint,
  net_minor bigint, components jsonb
)
language sql stable security invoker set search_path = pg_catalog, public
as $$
  with approved as (
    select s.user_id, s.currency_id, s.gross_minor, s.net_minor, s.lines
    from public.payroll_runs r
    join public.payslips s on s.tenant_id = r.tenant_id and s.run_id = r.id
    where r.tenant_id = p_tenant_id and r.status = 'approved'
      and r.period_month >= make_date(p_year, 1, 1)
      and r.period_month < make_date(p_year + 1, 1, 1)
  ), totals as (
    select a.user_id, a.currency_id, count(*) as months_paid,
           sum(a.gross_minor) as gross_minor, sum(a.net_minor) as net_minor
    from approved a group by a.user_id, a.currency_id
  ), breakdown as (
    select a.user_id, a.currency_id, line ->> 'kind' as kind, line ->> 'code' as code,
           line ->> 'applies_to' as applies_to, sum((line ->> 'amount_minor')::integer) as amount_minor
    from approved a cross join lateral jsonb_array_elements(a.lines) as items(line)
    group by a.user_id, a.currency_id, line ->> 'kind', line ->> 'code', line ->> 'applies_to'
  )
  select t.user_id, t.currency_id, t.months_paid, t.gross_minor, t.net_minor,
         jsonb_agg(jsonb_build_object('kind', b.kind, 'code', b.code,
                   'applies_to', b.applies_to, 'amount_minor', b.amount_minor)
                   order by b.kind, b.code, b.applies_to)
  from totals t join breakdown b on b.user_id = t.user_id and b.currency_id = t.currency_id
  group by t.user_id, t.currency_id, t.months_paid, t.gross_minor, t.net_minor
  order by t.user_id, t.currency_id;
$$;

revoke all on function public.payroll_salary_basis(uuid, uuid, date, numeric),
  public.payroll_annual_totals(uuid, integer) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.payroll_salary_basis(uuid, uuid, date, numeric),
      public.payroll_annual_totals(uuid, integer) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function public.payroll_salary_basis(uuid, uuid, date, numeric),
      public.payroll_annual_totals(uuid, integer) from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.payroll_salary_basis(uuid, uuid, date, numeric),
      public.payroll_annual_totals(uuid, integer) to service_role;
  end if;
end $$;

commit;
