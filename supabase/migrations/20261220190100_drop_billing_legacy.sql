-- LATER CLEANUP — DO NOT RUN until confirmed. Not backward compatible: run only after a deploy in
-- which nothing reads or writes these columns any more. Drops only; run it on its own, after
-- 20261220190000_drop_legacy.sql.
--
-- Drops: billing.amount (numeric, major units → replaced by subtotal_minor / total_minor + currency_id)
--        families.balance (stored → computed: issued invoices − payments, BillingService / FamiliesRepository)
--
-- Prerequisites:
--   20261220170000_billing_invoice_header.sql   total_minor backfilled from amount
--   20261220170200_billing_lines_payments.sql   legacy paid invoices carried over as payments
--   A deploy with WRITE_LEGACY_AMOUNT = false (app/api/modules/billing/billing.repository.ts) and
--   `amount` removed from INVOICE_COLUMNS / the Invoice type. families.balance is already neither
--   read nor written by the app (since the invoicing release).
--
-- Rollback: add the columns back as nullable numeric; fill billing.amount = total_minor / 100.0.
-- families.balance has no source of truth to restore: it is computed now.

begin;

-- Refuse if an invoice's legacy amount disagrees with total_minor (not carried over correctly).
do $$
declare bad integer;
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'billing' and column_name = 'amount') then
    execute $q$select count(*) from public.billing
      where amount is not null and total_minor <> round(amount * 100)::integer
        and not exists (select 1 from public.billing_lines l where l.billing_id = billing.id)$q$ into bad;
    if bad > 0 then
      raise exception '% legacy invoices have amount <> total_minor/100 — check 20261220170000 backfill first', bad;
    end if;
  end if;
end $$;

alter table public.billing drop column if exists amount;
alter table public.families drop column if exists balance;

commit;
