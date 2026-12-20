-- Contracts: link to a booking, simple electronic signature by every guardian, the signed copy.
--   status: 'draft' | 'sent' | 'partially_signed' | 'signed' | 'void'   (Zod: CONTRACT_STATUSES)
--   Existing values are mapped: 'Pending Signature' → 'sent', 'Signed' → 'signed',
--   'Cancelled' → 'void'. The app also reads the old values (normaliseContractStatus), so the
--   order of deploy and migration does not matter. RE-RUN the mapping (the UPDATE below) once
--   the new code is deployed, to convert rows the old code wrote in between.
--   monthly_fee_minor + currency_id: the fee in minor units (Rappen) for {{monthly_fee}}.
-- contract_signatures: one row per guardian who signed (via a parent_action_tokens link,
-- purpose 'contract_sign'). A simple electronic signature — not a qualified one (ZertES).
-- Additive. Safe to re-run.

alter table public.contracts add column if not exists booking_id uuid references public.kid_bookings(id) on delete set null;
alter table public.contracts add column if not exists sent_at timestamptz;
alter table public.contracts add column if not exists signed_at timestamptz;
alter table public.contracts add column if not exists signed_document_id uuid references public.documents(id) on delete set null;
alter table public.contracts add column if not exists monthly_fee_minor integer;
alter table public.contracts add column if not exists currency_id uuid references public.currency(id);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'contracts_monthly_fee_nonnegative') then
    alter table public.contracts add constraint contracts_monthly_fee_nonnegative
      check (monthly_fee_minor is null or monthly_fee_minor >= 0);
  end if;
end $$;

create index if not exists contracts_tenant_booking_idx on public.contracts (tenant_id, booking_id) where booking_id is not null;

-- Preview: status values before mapping.
select status, count(*) from public.contracts group by status order by status;

update public.contracts set status = 'sent' where status = 'Pending Signature';
update public.contracts set status = 'signed' where status = 'Signed';
update public.contracts set status = 'void' where status = 'Cancelled';
-- Mapped contracts that were sent/signed before: keep the dates we know.
update public.contracts set sent_at = created_at where sent_at is null and status in ('sent', 'partially_signed', 'signed');

create table if not exists public.contract_signatures (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  contract_id uuid not null references public.contracts(id) on delete cascade,
  parent_id uuid not null references public.parents(id),
  signed_name text not null,
  signed_at timestamptz not null default now(),
  ip text,
  user_agent text,
  constraint contract_signatures_once unique (contract_id, parent_id)
);

create index if not exists contract_signatures_tenant_contract_idx on public.contract_signatures (tenant_id, contract_id);
