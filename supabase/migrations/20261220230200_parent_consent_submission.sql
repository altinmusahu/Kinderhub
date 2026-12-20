-- Keep the token usable on validation failure. Contract decisions and the signature
-- either commit together or roll back together. Only called by the server.
create or replace function public.record_parent_consents(
  p_tenant_id uuid, p_token_hash text, p_kid_id uuid, p_decisions jsonb, p_language text,
  p_signed_name text, p_ip text, p_user_agent text
) returns boolean language plpgsql as $$
declare
  link public.parent_action_tokens%rowtype;
  source_method text;
  stamp timestamptz;
begin
  select * into link from public.parent_action_tokens
    where tenant_id = p_tenant_id and token_hash = p_token_hash and used_at is null
    for update;
  stamp := clock_timestamp();
  if link.id is null or link.expires_at <= stamp
      or jsonb_array_length(p_decisions) is null or jsonb_array_length(p_decisions) not between 1 and 8
      or jsonb_array_length(p_decisions) <> (select count(distinct d->>'purpose_key') from jsonb_array_elements(p_decisions) d)
    then return false; end if;

  if link.purpose = 'consent' and link.entity_type = 'kid' and link.entity_id = p_kid_id
      and p_signed_name is null then
    source_method := 'link';
  elsif link.purpose = 'contract_sign' and link.entity_type = 'contract' and p_signed_name is not null then
    perform 1 from public.contracts c join public.kids k
      on k.id = c.kid_id and k.tenant_id = c.tenant_id and k.family_id = c.family_id
      where c.tenant_id = p_tenant_id and c.id = link.entity_id and c.kid_id = p_kid_id
        and c.status in ('sent', 'partially_signed', 'Pending Signature') for update of c, k;
    if not found then return false; end if;
    insert into public.contract_signatures (tenant_id, contract_id, parent_id, signed_name, signed_at, ip, user_agent)
      values (p_tenant_id, link.entity_id, link.parent_id, p_signed_name, stamp, p_ip, p_user_agent)
      on conflict (contract_id, parent_id) do nothing;
    if not found then return false; end if;
    source_method := 'contract';
  else
    return false;
  end if;

  insert into public.kid_consents
    (tenant_id, kid_id, purpose_key, purpose_version, status, given_by_parent_id, method, language)
    select p_tenant_id, p_kid_id, d.purpose_key, d.purpose_version, d.status, link.parent_id, source_method, p_language
    from jsonb_to_recordset(p_decisions) as d(purpose_key text, purpose_version int, status text);
  update public.parent_action_tokens set used_at = stamp, used_ip = p_ip, used_user_agent = p_user_agent
    where id = link.id and tenant_id = p_tenant_id;
  return true;
end;
$$;
revoke all on function public.record_parent_consents(uuid,text,uuid,jsonb,text,text,text,text) from public, anon, authenticated;
grant execute on function public.record_parent_consents(uuid,text,uuid,jsonb,text,text,text,text) to service_role;
