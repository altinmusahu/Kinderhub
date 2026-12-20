-- tariffs: the price list the monthly run uses. unit: day / half_day / percentage_month (price for
-- 100 % care per month, scaled by the booking's care %). age_band {min_months, max_months|null};
-- income_bands [{label, max_income_minor|null, price_minor}] (stored and validated; see database.md).
-- A signed contract's monthly_fee_minor overrides the tariff. Additive; safe to re-run.

create table if not exists public.tariffs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  name text not null,
  unit text not null,
  price_minor integer not null check (price_minor >= 0),
  currency_id uuid not null references public.currency(id),
  valid_from date not null,
  valid_until date,
  location_id uuid references public.locations(id),
  age_band jsonb,
  income_bands jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tariffs_validity check (valid_until is null or valid_until >= valid_from)
);
create index if not exists tariffs_tenant_idx on public.tariffs (tenant_id, valid_from);

-- Every distinct families.plan becomes a tariff of that name (price 0 = "set a price"; the
-- billing page flags it). families.plan stays as the label that selects the tariff.
insert into public.tariffs (tenant_id, name, unit, price_minor, currency_id, valid_from)
select p.tenant_id, p.name, 'percentage_month', 0, c.id, date_trunc('month', current_date)::date
from (
  select distinct f.tenant_id, trim(f.plan) as name
  from public.families f
  where f.tenant_id is not null and coalesce(trim(f.plan), '') <> ''
) p
join lateral (
  select id from public.currency c where c.tenant_id = p.tenant_id and upper(c.currency) = 'CHF' order by id limit 1
) c on true
where not exists (select 1 from public.tariffs t where t.tenant_id = p.tenant_id and lower(t.name) = lower(p.name));
