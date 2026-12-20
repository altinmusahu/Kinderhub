-- Gap-free invoice numbers per tenant.
--   issue_invoice(): under a per-(tenant, scope) advisory lock, takes the next sequence number
--   (max + 1 within the scope: the year, or 'all' when numbering never resets), formats it as
--   prefix + zero-padded seq + suffix, and turns the draft into an issued invoice — in ONE
--   transaction, so a number is only ever used by an issued invoice. Numbers already taken (legacy
--   invoices) are skipped. Drafts have no number.
--   Triggers: a numbered invoice can't be deleted (void it instead) and its number can't change.
-- Only the service role may call it. Safe to re-run.

create or replace function public.issue_invoice(
  p_tenant_id uuid,
  p_billing_id uuid,
  p_scope text,
  p_prefix text,
  p_suffix text,
  p_pad integer,
  p_issued_at timestamptz
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_seq integer;
  v_number text;
begin
  perform pg_advisory_xact_lock(hashtextextended('invoice_seq:' || p_tenant_id::text || ':' || p_scope, 0));

  select status into v_status from public.billing
  where id = p_billing_id and tenant_id = p_tenant_id
  for update;
  if not found then
    return jsonb_build_object('code', 'NOT_FOUND');
  end if;
  if v_status <> 'draft' then
    return jsonb_build_object('code', 'NOT_DRAFT', 'status', v_status);
  end if;

  select coalesce(max(invoice_seq), 0) + 1 into v_seq
  from public.billing where tenant_id = p_tenant_id and invoice_seq_scope = p_scope;

  loop
    v_number := p_prefix || lpad(v_seq::text, greatest(p_pad, length(v_seq::text)), '0') || p_suffix;
    exit when not exists (select 1 from public.billing where tenant_id = p_tenant_id and invoice_number = v_number);
    v_seq := v_seq + 1;
  end loop;

  update public.billing
  set status = 'issued', invoice_seq = v_seq, invoice_seq_scope = p_scope, invoice_number = v_number,
      issued_at = p_issued_at, updated_at = now()
  where id = p_billing_id;

  return jsonb_build_object('code', 'ISSUED', 'seq', v_seq, 'number', v_number);
end;
$$;

revoke all on function public.issue_invoice(uuid, uuid, text, text, text, integer, timestamptz) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.issue_invoice(uuid, uuid, text, text, text, integer, timestamptz) from anon, authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.issue_invoice(uuid, uuid, text, text, text, integer, timestamptz) to service_role';
  end if;
end $$;

create or replace function public.billing_protect_numbers() returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    if old.invoice_seq is not null then
      raise exception 'Invoice % is numbered and cannot be deleted; void it instead', old.invoice_number;
    end if;
    return old;
  end if;
  if old.invoice_seq is not null and (new.invoice_seq is distinct from old.invoice_seq
      or new.invoice_seq_scope is distinct from old.invoice_seq_scope
      or new.invoice_number is distinct from old.invoice_number) then
    raise exception 'The number of invoice % cannot change', old.invoice_number;
  end if;
  return new;
end;
$$;

create or replace trigger billing_protect_numbers
  before update or delete on public.billing
  for each row execute function public.billing_protect_numbers();
