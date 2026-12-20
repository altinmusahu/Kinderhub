-- kid_bookings: which weekdays a child attends which class, from when to when. Swiss Kitas sell
-- places by weekday; the class page, the forecast and the capacity check read this table.
--   days: weekday key (same keys as classes.schedule: "Monday" … "Sunday") →
--         'full' | 'half_am' | 'half_pm' | 'none'   (Zod: BOOKING_DAY_VALUES)
--   care_percentage: derived in the service from days and tenant_settings 'booking.day_units'
--   status: 'planned' (offer / contract not signed yet) | 'active' (contracted; may start in the
--           future) | 'ended'                          (Zod: BOOKING_STATUSES)
--   migrated: true for the rows backfilled below — the Kita should check and correct them.
-- kids.class_id stays the class of the booking that is active today (kept in sync by
-- save_kid_booking() and the daily /api/cron/bookings job).
-- Additive. Safe to re-run (the backfill skips children that already have a booking).

create table if not exists public.kid_bookings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  kid_id uuid not null references public.kids(id) on delete cascade,
  class_id uuid not null references public.classes(id),
  valid_from date not null,
  valid_until date,
  days jsonb not null,
  care_percentage numeric(5,1) not null default 0,
  status text not null default 'planned',
  migrated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kid_bookings_dates check (valid_until is null or valid_until >= valid_from)
);

create index if not exists kid_bookings_tenant_kid_idx on public.kid_bookings (tenant_id, kid_id);
create index if not exists kid_bookings_tenant_class_status_idx on public.kid_bookings (tenant_id, class_id, status);

-- ── Backfill ────────────────────────────────────────────────────────────────────────────────
-- Preview: the bookings that will be created (one per child currently in a class).
select k.tenant_id, k.id as kid_id, k.firstname, k.lastname, c.name as class_name, c.schedule
from public.kids k
join public.classes c on c.id = k.class_id and c.tenant_id = k.tenant_id
where k.class_id is not null
  and k.tenant_id is not null
  and not exists (select 1 from public.kid_bookings b where b.kid_id = k.id);

-- Every class-schedule day 'full', the other weekdays 'none'. A class without a schedule gets
-- Monday–Friday. care_percentage uses the default day units (full = 1, 5 units = 100 %).
insert into public.kid_bookings (tenant_id, kid_id, class_id, valid_from, valid_until, days, care_percentage, status, migrated)
select
  k.tenant_id, k.id, k.class_id,
  least(coalesce(k.created_at::date, current_date), current_date),
  null,
  d.days,
  round(d.full_days * 100.0 / 5, 1),
  'active',
  true
from public.kids k
join public.classes c on c.id = k.class_id and c.tenant_id = k.tenant_id
cross join lateral (
  select
    jsonb_object_agg(w.day, case when w.on then 'full' else 'none' end) as days,
    count(*) filter (where w.on) as full_days
  from (
    select wd.day,
      case
        when c.schedule is null or jsonb_typeof(c.schedule::jsonb) <> 'object' or c.schedule::jsonb = '{}'::jsonb
          then wd.day in ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday')
        else c.schedule::jsonb ? wd.day
      end as on
    from unnest(array['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']) as wd(day)
  ) w
) d
where k.class_id is not null
  and k.tenant_id is not null
  and not exists (select 1 from public.kid_bookings b where b.kid_id = k.id);

-- ── save_kid_booking ────────────────────────────────────────────────────────────────────────
-- Creates (p_booking_id null) or updates a booking in one transaction. For an 'active' booking
-- it locks the class row and checks capacity PER WEEKDAY against the class's other active
-- bookings: a full day takes a morning and an afternoon place, a half day one of them, and
-- neither half may exceed classes.capacity on any date the booking covers. The same rule is in
-- lib/bookings.ts (checkWeekdayCapacity), which gives the user a helpful message first; this is
-- the race-free re-check. The age range is decided by the app before the call (unchanged); an
-- override reason is written to class_enrollment_overrides here, like enroll_kid_in_class().
-- Then it ends the child's earlier active booking the day before this one starts and sets
-- kids.class_id to the class of the booking active on p_today (null if none).
--
-- Returns jsonb { code, booking_id?, weekday?, date? }, code one of:
--   'SAVED' | 'CLASS_FULL' | 'OVERLAP' | 'CLASS_NOT_FOUND' | 'KID_NOT_FOUND' | 'BOOKING_NOT_FOUND'

create or replace function public.save_kid_booking(
  p_tenant_id uuid,
  p_booking_id uuid,
  p_kid_id uuid,
  p_class_id uuid,
  p_days jsonb,
  p_valid_from date,
  p_valid_until date,
  p_status text,
  p_care_percentage numeric,
  p_created_by uuid default null,
  p_override_reason text default null,
  p_kid_age_months integer default null,
  p_reference_date date default null,
  p_today date default current_date
) returns jsonb
language plpgsql
as $$
declare
  v_capacity numeric;
  v_min integer;
  v_max integer;
  v_day text;
  v_value text;
  v_own_am integer;
  v_own_pm integer;
  v_at date;
  v_am integer;
  v_pm integer;
  v_id uuid;
  v_class uuid;
begin
  select capacity, min_age_months, max_age_months into v_capacity, v_min, v_max
    from public.classes where id = p_class_id and tenant_id = p_tenant_id
    for update;
  if not found then return jsonb_build_object('code', 'CLASS_NOT_FOUND'); end if;

  perform 1 from public.kids where id = p_kid_id and tenant_id = p_tenant_id for update;
  if not found then return jsonb_build_object('code', 'KID_NOT_FOUND'); end if;

  if p_booking_id is not null then
    perform 1 from public.kid_bookings
      where id = p_booking_id and tenant_id = p_tenant_id and kid_id = p_kid_id
      for update;
    if not found then return jsonb_build_object('code', 'BOOKING_NOT_FOUND'); end if;
  end if;

  if p_status = 'active' then
    -- Another active booking of this child starting on/after this one: edit that one instead.
    if exists (
      select 1 from public.kid_bookings b
      where b.tenant_id = p_tenant_id and b.kid_id = p_kid_id and b.status = 'active'
        and b.id is distinct from p_booking_id and b.valid_from >= p_valid_from
    ) then
      return jsonb_build_object('code', 'OVERLAP');
    end if;

    -- Per-weekday capacity: check at this booking's start and at every later start of another
    -- booking inside its period (occupancy only rises at a start date).
    for v_day, v_value in select key, value #>> '{}' from jsonb_each(p_days) loop
      v_own_am := case when v_value in ('full', 'half_am') then 1 else 0 end;
      v_own_pm := case when v_value in ('full', 'half_pm') then 1 else 0 end;
      continue when v_own_am = 0 and v_own_pm = 0;
      for v_at in
        select p_valid_from
        union
        select b.valid_from from public.kid_bookings b
        where b.tenant_id = p_tenant_id and b.class_id = p_class_id and b.status = 'active'
          and b.kid_id <> p_kid_id
          and b.valid_from > p_valid_from
          and (p_valid_until is null or b.valid_from <= p_valid_until)
      loop
        select
          count(*) filter (where b.days ->> v_day in ('full', 'half_am')),
          count(*) filter (where b.days ->> v_day in ('full', 'half_pm'))
        into v_am, v_pm
        from public.kid_bookings b
        where b.tenant_id = p_tenant_id and b.class_id = p_class_id and b.status = 'active'
          and b.kid_id <> p_kid_id
          and b.valid_from <= v_at and (b.valid_until is null or b.valid_until >= v_at);
        if v_am + v_own_am > v_capacity or v_pm + v_own_pm > v_capacity then
          return jsonb_build_object('code', 'CLASS_FULL', 'weekday', v_day, 'date', v_at);
        end if;
      end loop;
    end loop;

    -- End the child's earlier active booking the day before this one starts.
    update public.kid_bookings b
      set valid_until = p_valid_from - 1,
          status = case when p_valid_from - 1 < p_today then 'ended' else b.status end,
          updated_at = now()
      where b.tenant_id = p_tenant_id and b.kid_id = p_kid_id and b.status = 'active'
        and b.id is distinct from p_booking_id
        and (b.valid_until is null or b.valid_until >= p_valid_from);
  end if;

  if p_override_reason is not null then
    insert into public.class_enrollment_overrides
      (tenant_id, class_id, kid_id, override_type, reason, kid_age_months,
       min_age_months, max_age_months, reference_date, created_by)
    values
      (p_tenant_id, p_class_id, p_kid_id, 'age_range', p_override_reason, p_kid_age_months,
       v_min, v_max, coalesce(p_reference_date, p_today), p_created_by);
  end if;

  if p_booking_id is null then
    insert into public.kid_bookings
      (tenant_id, kid_id, class_id, valid_from, valid_until, days, care_percentage, status)
    values
      (p_tenant_id, p_kid_id, p_class_id, p_valid_from, p_valid_until, p_days, p_care_percentage, p_status)
    returning id into v_id;
  else
    update public.kid_bookings
      set class_id = p_class_id, valid_from = p_valid_from, valid_until = p_valid_until,
          days = p_days, care_percentage = p_care_percentage, status = p_status,
          migrated = false, updated_at = now()
      where id = p_booking_id and tenant_id = p_tenant_id;
    v_id := p_booking_id;
  end if;

  -- kids.class_id = class of the booking active today.
  select b.class_id into v_class from public.kid_bookings b
    where b.tenant_id = p_tenant_id and b.kid_id = p_kid_id and b.status = 'active'
      and b.valid_from <= p_today and (b.valid_until is null or b.valid_until >= p_today)
    order by b.valid_from desc limit 1;
  update public.kids set class_id = v_class
    where id = p_kid_id and tenant_id = p_tenant_id and class_id is distinct from v_class;
  if p_status = 'active' then
    update public.kids set status = 'enrolled'
      where id = p_kid_id and tenant_id = p_tenant_id and status <> 'enrolled';
  end if;

  return jsonb_build_object('code', 'SAVED', 'booking_id', v_id);
end;
$$;

-- Only the server (service role) may call it.
revoke all on function public.save_kid_booking(uuid, uuid, uuid, uuid, jsonb, date, date, text, numeric, uuid, text, integer, date, date) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.save_kid_booking(uuid, uuid, uuid, uuid, jsonb, date, date, text, numeric, uuid, text, integer, date, date) from anon, authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.save_kid_booking(uuid, uuid, uuid, uuid, jsonb, date, date, text, numeric, uuid, text, integer, date, date) to service_role';
  end if;
end $$;
