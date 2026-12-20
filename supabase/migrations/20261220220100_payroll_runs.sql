-- Monthly payroll snapshots. Requires 20261220220000_payroll_terms.sql.
-- Server only. Apply can() and SensitiveAccessService.record() before exposing
-- any payroll data. Employee self-service must filter by tenant, session user
-- and approved status, including when serving a PDF.
begin;
set local lock_timeout = '5s';

create table if not exists public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  period_month date not null check (extract(day from period_month) = 1),
  status text not null default 'draft',
  rates_snapshot jsonb not null, -- populated by payroll_guard_run()
  approved_by uuid references public.users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, period_month),
  unique (tenant_id, id),
  constraint payroll_run_state check (
    (status = 'draft' and approved_by is null and approved_at is null)
    or (status = 'approved' and approved_by is not null and approved_at is not null)
  )
);

-- Signed line amounts are in minor units. Earnings and gross adjustments
-- count towards gross. Deductions reduce net. The code identifies the component
-- for PDF translation and annual reporting (base, thirteenth, ahv, etc.).
-- An adjustment carries corrects_payslip_id, pointing to last month's slip,
-- and applies_to ("gross" for pay corrections, "net" for deduction corrections).
create table if not exists public.payslips (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  run_id uuid not null,
  user_id uuid not null references public.users(id),
  gross_minor integer not null,
  lines jsonb not null check (jsonb_typeof(lines) = 'array' and lines <> '[]'::jsonb),
  net_minor integer not null,
  currency_id uuid not null references public.currency(id),
  pdf_document_id uuid unique references public.documents(id),
  foreign key (tenant_id, run_id) references public.payroll_runs(tenant_id, id),
  unique (tenant_id, run_id, user_id)
);

create index if not exists payslips_employee_idx
  on public.payslips (tenant_id, user_id, run_id);

-- Supabase may grant API roles access to new tables by default. Only the
-- server needs direct access. Leave privileges on existing tables unchanged.
revoke all on public.payroll_runs, public.payslips from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.payroll_runs, public.payslips from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.payroll_runs, public.payslips from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke truncate on public.payroll_runs, public.payslips from service_role;
    grant select, insert, update, delete on public.payroll_runs, public.payslips to service_role;
  end if;
end $$;

create or replace function public.payroll_guard_run() returns trigger
language plpgsql set search_path = pg_catalog, public
as $$
declare
  rates jsonb;
begin
  if tg_op <> 'INSERT' then
    if old.status = 'approved' then
      raise exception 'Approved payroll runs cannot be changed or deleted';
    end if;
    if tg_op = 'DELETE' then return old; end if;
    if (new.id, new.tenant_id, new.period_month, new.created_at, new.rates_snapshot)
       is distinct from (old.id, old.tenant_id, old.period_month, old.created_at, old.rates_snapshot) then
      raise exception 'Payroll run identity, period and rate snapshot are fixed';
    end if;
  elsif new.status <> 'draft' then
    raise exception 'Create payroll runs as drafts';
  end if;

  select s.value into rates from public.tenant_settings s
    where s.tenant_id = new.tenant_id
      and s.key = 'payroll.rates.' || to_char(new.period_month, 'YYYY')
    for share;
  if (rates -> 'confirmed') is distinct from 'true'::jsonb then
    raise exception 'Confirm payroll rates for this tenant and year first';
  end if;
  if tg_op = 'INSERT' then
    new.rates_snapshot := rates;
  elsif new.status = 'approved' then
    if rates is distinct from old.rates_snapshot then
      raise exception 'Rates changed. Rebuild this draft before approval';
    end if;
    if not exists (
      select 1 from public.users u
      join public.role_permissions p on p.role_id = u.role_id and p.tenant_id = u.tenant_id
      where u.id = new.approved_by and u.tenant_id = new.tenant_id
        and u.is_active and p.resource = 'payroll' and p.level = 'full'
    ) then
      raise exception 'A payroll approver with full access in this tenant is required';
    end if;
    if not exists (
      select 1 from public.payslips s where s.tenant_id = new.tenant_id and s.run_id = new.id
    ) then
      raise exception 'An empty payroll run cannot be approved';
    end if;
    new.approved_at := clock_timestamp();
  end if;
  return new;
end;
$$;

create or replace trigger payroll_guard_run
  before insert or update or delete on public.payroll_runs
  for each row execute function public.payroll_guard_run();

-- Lock the same parent row as approval, including for inserts and deletes.
-- A concurrent writer waking up after approval sees the approved status.
create or replace function public.payroll_guard_slip() returns trigger
language plpgsql set search_path = pg_catalog, public
as $$
declare
  parent public.payroll_runs%rowtype;
  item jsonb;
  amount integer;
  gross bigint := 0;
  net bigint := 0;
begin
  if tg_op = 'UPDATE' and (new.id, new.tenant_id, new.run_id, new.user_id)
      is distinct from (old.id, old.tenant_id, old.run_id, old.user_id) then
    raise exception 'A payslip cannot move to another run, employee or tenant';
  end if;
  if tg_op = 'DELETE' then
    select * into parent from public.payroll_runs
      where tenant_id = old.tenant_id and id = old.run_id for update;
  else
    select * into parent from public.payroll_runs
      where tenant_id = new.tenant_id and id = new.run_id for update;
  end if;
  if parent.status is distinct from 'draft' then
    raise exception 'Only a draft payroll run can be changed';
  end if;
  if tg_op = 'DELETE' then return old; end if;

  if not exists (select 1 from public.users where tenant_id = new.tenant_id and id = new.user_id)
     or not exists (select 1 from public.currency where tenant_id = new.tenant_id and id = new.currency_id) then
    raise exception 'Employee and currency must belong to the payroll tenant';
  end if;
  -- No user_id on the document itself. This keeps it out of the staff
  -- documents tab and the ordinary document directory.
  if new.pdf_document_id is not null and not exists (
    select 1 from public.documents d
    where d.tenant_id = new.tenant_id and d.id = new.pdf_document_id
      and d.entity_type = 'payslip' and d.entity_id = new.id
      and d.user_id is null and d.family_id is null and d.parent_id is null
      and d.kid_id is null and d.class_id is null and d.class_curriculum_id is null
  ) then
    raise exception 'Invalid payslip document';
  end if;

  for item in select value from jsonb_array_elements(new.lines) loop
    if jsonb_typeof(item -> 'amount_minor') is distinct from 'number'
       or (item ->> 'amount_minor') !~ '^-?[0-9]+$'
       or jsonb_typeof(item -> 'code') is distinct from 'string'
       or btrim(item ->> 'code') = '' then
      raise exception 'A payslip line requires a code and integer amount_minor';
    end if;
    amount := (item ->> 'amount_minor')::integer;
    case item ->> 'kind'
      when 'earning' then
        if amount < 0 then raise exception 'Earnings must be nonnegative'; end if;
        gross := gross + amount;
      when 'deduction' then
        if amount > 0 then raise exception 'Deductions must be nonpositive'; end if;
      when 'adjustment' then
        if not exists (
          select 1 from public.payslips s
          join public.payroll_runs r on r.tenant_id = s.tenant_id and r.id = s.run_id
          where s.tenant_id = new.tenant_id and s.user_id = new.user_id
            and s.currency_id = new.currency_id and s.id = (item ->> 'corrects_payslip_id')::uuid
            and r.status = 'approved' and r.period_month = parent.period_month - interval '1 month'
        ) then
          raise exception 'Adjustment requires the same employee and currency in the previous approved month';
        end if;
        if item ->> 'applies_to' = 'gross' then
          gross := gross + amount;
        elsif (item ->> 'applies_to') is distinct from 'net' then
          raise exception 'Specify gross or net for an adjustment';
        end if;
      else
        raise exception 'Invalid payslip line kind';
    end case;
    net := net + amount;
  end loop;
  if new.gross_minor <> gross or new.net_minor <> net then
    raise exception 'Payslip lines do not match gross and net amounts';
  end if;
  return new;
end;
$$;

create or replace trigger payroll_guard_slip
  before insert or update or delete on public.payslips
  for each row execute function public.payroll_guard_slip();

commit;
