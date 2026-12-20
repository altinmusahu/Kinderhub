-- Subsidies (Betreuungsgutscheine / kiBon / municipal and cantonal childcare subsidies).
--   subsidy_programs: who pays (a municipality's voucher programme …), invoiced monthly as
--                     billing.payer_type = 'subsidy_program', billing.payer_id = subsidy_programs.id.
--   kid_subsidies:    a child's decision (Verfügung): programme, period, amount, confirmed care %.
-- Decision letters are documents with entity_type 'kid_subsidy' (no new column on documents).
-- Text "enums" (amount_type, status) are validated with Zod. New tables only: backward compatible.
--
-- Money (CLAUDE.md): amounts are integer minor units + currency_id. The brief's single
-- `amount numeric` is split by meaning so no column mixes francs and percentages:
--   amount_type 'fixed_month' / 'per_day' → amount_minor (Rappen) + currency_id
--   amount_type 'percentage'              → percent (0–100, of the care fee)

begin;

create table if not exists public.subsidy_programs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  name text not null,
  municipality text,
  canton text,                        -- 2-letter canton code (Zod)
  payer_name text,                    -- debtor name on the programme's invoices
  payer_address text,                 -- "Street no, NPA City" (structured on the QR-bill when it parses)
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subsidy_programs_name_not_blank check (btrim(name) <> '')
);
create unique index if not exists subsidy_programs_tenant_name_idx on public.subsidy_programs (tenant_id, lower(btrim(name)));

create table if not exists public.kid_subsidies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  kid_id uuid not null references public.kids(id) on delete cascade,
  program_id uuid not null references public.subsidy_programs(id) on delete restrict,
  booking_id uuid references public.kid_bookings(id) on delete set null,   -- null = all of the child's bookings
  valid_from date not null,
  valid_until date,
  amount_type text not null,          -- fixed_month | per_day | percentage (Zod)
  amount_minor integer,               -- fixed_month: per full month; per_day: per booked day unit
  currency_id uuid references public.currency(id),
  percent numeric(6,3),               -- percentage: share of the care fee
  reference_number text,              -- the decision's number (never an AHV number: Zod, D7)
  confirmed_care_percentage numeric(5,1),
  status text not null default 'pending',   -- pending | approved | ended (Zod)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kid_subsidies_dates check (valid_until is null or valid_until >= valid_from),
  constraint kid_subsidies_amount check (
    (amount_type in ('fixed_month', 'per_day') and amount_minor is not null and amount_minor >= 0 and currency_id is not null and percent is null)
    or (amount_type = 'percentage' and percent is not null and percent >= 0 and percent <= 100 and amount_minor is null)
  ),
  constraint kid_subsidies_confirmed_pct check (confirmed_care_percentage is null or (confirmed_care_percentage >= 0 and confirmed_care_percentage <= 100))
);
create index if not exists kid_subsidies_tenant_kid_idx on public.kid_subsidies (tenant_id, kid_id);
create index if not exists kid_subsidies_tenant_program_idx on public.kid_subsidies (tenant_id, program_id);
create index if not exists kid_subsidies_tenant_status_idx on public.kid_subsidies (tenant_id, status, valid_from);

commit;
