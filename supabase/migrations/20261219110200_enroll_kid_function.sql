-- Atomic enrollment. The app checks the age range (and override permission) first; this
-- function then locks the class row, re-counts and enrolls in one transaction, so two people
-- taking the last spot at the same time can't both succeed. The override audit row is written
-- in the same transaction. Called via supabaseAdmin.rpc('enroll_kid_in_class', …).
--
-- Returns: 'ENROLLED' | 'ALREADY_ENROLLED' | 'CLASS_FULL' | 'CLASS_NOT_FOUND' | 'KID_NOT_FOUND'

create or replace function public.enroll_kid_in_class(
  p_tenant_id uuid,
  p_class_id uuid,
  p_kid_id uuid,
  p_created_by uuid,
  p_override_reason text default null,
  p_kid_age_months integer default null,
  p_reference_date date default null
) returns text
language plpgsql
as $$
declare
  v_capacity numeric;
  v_min integer;
  v_max integer;
  v_current uuid;
  v_enrolled integer;
begin
  select capacity, min_age_months, max_age_months
    into v_capacity, v_min, v_max
    from public.classes
    where id = p_class_id and tenant_id = p_tenant_id
    for update;
  if not found then return 'CLASS_NOT_FOUND'; end if;

  select class_id into v_current
    from public.kids
    where id = p_kid_id and tenant_id = p_tenant_id
    for update;
  if not found then return 'KID_NOT_FOUND'; end if;
  if v_current is not distinct from p_class_id then return 'ALREADY_ENROLLED'; end if;

  select count(*) into v_enrolled
    from public.kids
    where tenant_id = p_tenant_id and class_id = p_class_id;
  if v_enrolled >= v_capacity then return 'CLASS_FULL'; end if;

  if p_override_reason is not null then
    insert into public.class_enrollment_overrides
      (tenant_id, class_id, kid_id, override_type, reason, kid_age_months,
       min_age_months, max_age_months, reference_date, created_by)
    values
      (p_tenant_id, p_class_id, p_kid_id, 'age_range', p_override_reason, p_kid_age_months,
       v_min, v_max, coalesce(p_reference_date, current_date), p_created_by);
  end if;

  update public.kids set class_id = p_class_id
    where id = p_kid_id and tenant_id = p_tenant_id;
  return 'ENROLLED';
end;
$$;

-- Only the server (service role) may call it; PostgREST would otherwise expose it to the anon key.
revoke all on function public.enroll_kid_in_class(uuid, uuid, uuid, uuid, text, integer, date) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.enroll_kid_in_class(uuid, uuid, uuid, uuid, text, integer, date) from anon, authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.enroll_kid_in_class(uuid, uuid, uuid, uuid, text, integer, date) to service_role';
  end if;
end $$;
