-- billing_lines (invoice lines) and payments. Money in integer minor units (Rappen).
-- line_type / method / source are validated with Zod (not Postgres enums). Additive; safe to re-run.

create table if not exists public.billing_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  billing_id uuid not null references public.billing(id) on delete cascade,
  kid_id uuid references public.kids(id) on delete set null,
  booking_id uuid references public.kid_bookings(id) on delete set null,
  description text not null,
  quantity numeric(12, 4) not null,
  unit_price_minor integer not null,
  amount_minor integer not null,
  -- tuition / meal / extra / discount / subsidy / fee
  line_type text not null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  -- The amount is always quantity × unit price, rounded half away from zero to a Rappen.
  constraint billing_lines_amount check (amount_minor = round(quantity * unit_price_minor)::integer)
);
create index if not exists billing_lines_tenant_billing_idx on public.billing_lines (tenant_id, billing_id, position);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  -- null = not matched yet (manual match queue) or a credit on the family
  billing_id uuid references public.billing(id) on delete set null,
  family_id uuid references public.families(id) on delete set null,
  amount_minor integer not null check (amount_minor > 0),
  currency_id uuid not null references public.currency(id),
  paid_at date not null,
  -- qr_bill / bank_transfer / cash / card / other
  method text not null,
  -- the creditor reference the payer used (QRR / SCOR), as read from the bank file
  bank_reference text,
  -- manual / camt054 / camt053
  source text not null default 'manual',
  -- bank files: one row per bank entry (AcctSvcrRef / end-to-end id), so a re-upload adds nothing
  import_key text,
  payer_name text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists payments_tenant_billing_idx on public.payments (tenant_id, billing_id);
create index if not exists payments_tenant_family_idx on public.payments (tenant_id, family_id);
create index if not exists payments_tenant_unmatched_idx on public.payments (tenant_id, paid_at desc) where billing_id is null;
create unique index if not exists payments_tenant_import_key_idx on public.payments (tenant_id, import_key) where import_key is not null;

-- Legacy invoices marked paid: one payment each, so the computed family balance matches.
insert into public.payments (tenant_id, billing_id, family_id, amount_minor, currency_id, paid_at, method, source, import_key)
select b.tenant_id, b.id, b.family_id, b.total_minor, b.currency_id, coalesce(b.due_date, current_date), 'other', 'manual', 'legacy:' || b.id
from public.billing b
where b.status = 'paid' and b.total_minor > 0 and b.currency_id is not null and b.tenant_id is not null
on conflict do nothing;

-- After running, compare the old stored balance with the computed one (major units):
--   select f.id, f.name, f.balance as stored,
--     (coalesce((select sum(total_minor) from public.billing b where b.family_id = f.id and b.status not in ('draft', 'void')), 0)
--      - coalesce((select sum(amount_minor) from public.payments p where p.family_id = f.id), 0)) / 100.0 as computed
--   from public.families f
--   where f.balance is distinct from
--     (coalesce((select sum(total_minor) from public.billing b where b.family_id = f.id and b.status not in ('draft', 'void')), 0)
--      - coalesce((select sum(amount_minor) from public.payments p where p.family_id = f.id), 0)) / 100.0;
