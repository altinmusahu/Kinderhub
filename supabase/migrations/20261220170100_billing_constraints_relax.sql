-- Two constraint changes on billing, kept apart from the additive files (D4). Nothing is
-- deleted and no column is dropped: both only RELAX a rule, so old code keeps working.
--   * family_id becomes nullable: invoices to a subsidy programme have no family.
--   * invoice_number was unique across ALL tenants; invoice numbers are per tenant
--     ("2027-00001" in every Kita), so the global unique constraint is replaced by
--     UNIQUE (tenant_id, invoice_number). The new index is created first.
-- Run before deploying the invoicing code. Safe to re-run.
--
-- Preview (must return no rows, or the new index can't be built):
--   select tenant_id, invoice_number, count(*) from public.billing
--   where invoice_number is not null group by 1, 2 having count(*) > 1;

alter table public.billing alter column family_id drop not null;

create unique index if not exists billing_tenant_invoice_number_idx
  on public.billing (tenant_id, invoice_number) where invoice_number is not null;

do $$
declare
  c record;
begin
  -- Unique constraints / indexes on invoice_number alone (whatever they are named).
  for c in
    select con.conname
    from pg_constraint con
    join pg_attribute a on a.attrelid = con.conrelid and a.attnum = any (con.conkey)
    where con.conrelid = 'public.billing'::regclass and con.contype = 'u'
      and array_length(con.conkey, 1) = 1 and a.attname = 'invoice_number'
  loop
    execute format('alter table public.billing drop constraint %I', c.conname);
  end loop;
  for c in
    select i.relname
    from pg_index x
    join pg_class i on i.oid = x.indexrelid
    join pg_attribute a on a.attrelid = x.indrelid and a.attnum = x.indkey[0]
    where x.indrelid = 'public.billing'::regclass and x.indisunique and not x.indisprimary
      and x.indnatts = 1 and a.attname = 'invoice_number'
      and not exists (select 1 from pg_constraint con where con.conindid = x.indexrelid)
  loop
    execute format('drop index public.%I', c.relname);
  end loop;
end $$;
