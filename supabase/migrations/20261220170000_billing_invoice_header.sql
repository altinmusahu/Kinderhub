-- billing becomes the invoice header (real invoicing). Additive + backfill; safe to re-run.
--
--   * every tenant gets a CHF row in currency if it has none (the default invoice currency)
--   * new columns: currency_id, period_start/end, issued_at, subtotal/total/paid in minor units
--     (Rappen, integer), qr_reference, pdf_document_id → documents, reminder_level (0–3) +
--     last_reminder_at,
--     payer_type ('family' | 'subsidy_program', Zod) + payer_id (no FK: points at the payer of
--     that type), updated_at, invoice_seq + invoice_seq_scope (gap-free numbering, see
--     20261220170400_issue_invoice.sql)
--   * status mapped to draft / issued / partially_paid / paid / overdue / void
--   * `amount` (numeric, major units) stays readable and is still written by the code, until the
--     UI has switched; it is dropped by a later DROP file.
--   * families.balance gets default 0: the code stops writing it (balance = invoices − payments,
--     computed in the service); dropped by a later DROP file.
--
-- Preview before running (legacy status values and how they map):
--   select status, count(*) from public.billing group by status order by 2 desc;

-- 1. A CHF currency row per tenant.
insert into public.currency (tenant_id, currency, symbol)
select t.id, 'CHF', 'CHF'
from public.tenants t
where not exists (select 1 from public.currency c where c.tenant_id = t.id and upper(c.currency) = 'CHF');

-- 2. New header columns.
alter table public.billing add column if not exists currency_id uuid references public.currency(id);
alter table public.billing add column if not exists period_start date;
alter table public.billing add column if not exists period_end date;
alter table public.billing add column if not exists issued_at timestamptz;
alter table public.billing add column if not exists subtotal_minor integer not null default 0;
alter table public.billing add column if not exists total_minor integer not null default 0;
alter table public.billing add column if not exists paid_minor integer not null default 0;
alter table public.billing add column if not exists qr_reference text;
alter table public.billing add column if not exists pdf_document_id uuid references public.documents(id) on delete set null;
alter table public.billing add column if not exists reminder_level integer not null default 0;
-- When the last reminder went out: the next level waits for the gap between the levels' days.
alter table public.billing add column if not exists last_reminder_at timestamptz;
alter table public.billing add column if not exists payer_type text not null default 'family';
alter table public.billing add column if not exists payer_id uuid;
alter table public.billing add column if not exists updated_at timestamptz not null default now();
alter table public.billing add column if not exists invoice_seq integer;
alter table public.billing add column if not exists invoice_seq_scope text;

-- 3. Backfill from the legacy columns.
update public.billing b set currency_id = c.id
from public.currency c
where b.currency_id is null and c.tenant_id = b.tenant_id and upper(c.currency) = 'CHF';

update public.billing
set subtotal_minor = round(coalesce(amount, 0) * 100)::integer,
    total_minor    = round(coalesce(amount, 0) * 100)::integer
where total_minor = 0 and coalesce(amount, 0) <> 0;

update public.billing set status = case
    when lower(trim(coalesce(status, ''))) in ('draft') then 'draft'
    when lower(trim(coalesce(status, ''))) in ('paid', 'settled') then 'paid'
    when lower(trim(coalesce(status, ''))) in ('overdue', 'late') then 'overdue'
    when lower(trim(coalesce(status, ''))) in ('partially paid', 'partially_paid', 'partial') then 'partially_paid'
    when lower(trim(coalesce(status, ''))) in ('void', 'cancelled', 'canceled') then 'void'
    else 'issued'
  end
where status is null or status not in ('draft', 'issued', 'partially_paid', 'paid', 'overdue', 'void');

-- Legacy "paid": paid in full (a matching payments row is added in 20261220170200).
update public.billing set paid_minor = total_minor where status = 'paid' and paid_minor = 0;

-- 4. Checks and indexes.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'billing_amounts_nonnegative') then
    alter table public.billing add constraint billing_amounts_nonnegative
      check (subtotal_minor >= 0 and total_minor >= 0 and paid_minor >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'billing_reminder_level_range') then
    alter table public.billing add constraint billing_reminder_level_range check (reminder_level between 0 and 3);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'billing_period_order') then
    alter table public.billing add constraint billing_period_order
      check (period_start is null or period_end is null or period_end >= period_start);
  end if;
end $$;

create index if not exists billing_tenant_status_due_idx on public.billing (tenant_id, status, due_date);
create unique index if not exists billing_tenant_qr_reference_idx
  on public.billing (tenant_id, qr_reference) where qr_reference is not null;
-- Gap-free numbering: one number per (tenant, scope, seq).
create unique index if not exists billing_tenant_invoice_seq_idx
  on public.billing (tenant_id, invoice_seq_scope, invoice_seq) where invoice_seq is not null;
-- The monthly run bills a family at most once per period (void invoices don't count).
create unique index if not exists billing_family_period_idx
  on public.billing (tenant_id, family_id, period_start)
  where period_start is not null and payer_type = 'family' and status <> 'void';

-- 5. families.balance is no longer written by the code.
alter table public.families alter column balance set default 0;
