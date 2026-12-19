-- Class age range: free-text classes.average_year ("3-5", "2–3 yr") → two inclusive integer
-- bounds in months, compared against a child's age in completed months (lib/age-range.ts).
--   "2-3"  → 24 / 47   (2nd birthday up to the day before the 4th)
--   "3-5"  → 36 / 71
--   "18-30 mo" → 18 / 30
-- Values that can't be parsed are left NULL (no range = no enforcement) and reported with
-- RAISE NOTICE so they can be fixed by hand. average_year is kept, nullable and no longer
-- written by the app, so this migration is safe to run before the new code is deployed;
-- drop it in a later migration once every class has a range.
-- Safe to re-run: only classes without bounds are parsed.

alter table public.classes add column if not exists min_age_months integer;
alter table public.classes add column if not exists max_age_months integer;
alter table public.classes alter column average_year drop not null;

do $$
declare
  r record;
  normalized text;
  m text[];
  unparsed integer := 0;
begin
  for r in
    select id, name, average_year
    from public.classes
    where min_age_months is null and max_age_months is null
  loop
    normalized := lower(btrim(translate(coalesce(r.average_year, ''), '–—', '--')));

    -- Years: "3-5", "3 - 5 yr", "3-5 years", "3-5 Jahre"
    m := regexp_match(normalized, '^(\d{1,2})\s*-\s*(\d{1,2})\s*(y|yr|yrs|year|years|j|jahre)?\.?$');
    if m is not null and m[1]::int <= m[2]::int then
      update public.classes
        set min_age_months = m[1]::int * 12,
            max_age_months = (m[2]::int + 1) * 12 - 1
        where id = r.id;
      continue;
    end if;

    -- Months: "18-30 mo", "18-30 months", "18-30 Monate"
    m := regexp_match(normalized, '^(\d{1,3})\s*-\s*(\d{1,3})\s*(m|mo|mos|month|months|mt|monate)\.?$');
    if m is not null and m[1]::int <= m[2]::int then
      update public.classes
        set min_age_months = m[1]::int,
            max_age_months = m[2]::int
        where id = r.id;
      continue;
    end if;

    unparsed := unparsed + 1;
    raise notice 'classes.average_year not parsed — set the range by hand: class_id=% name=% value=%',
      r.id, r.name, coalesce(r.average_year, '<null>');
  end loop;

  raise notice 'class age range backfill done, % class(es) left without a range', unparsed;
end $$;

alter table public.classes drop constraint if exists classes_age_range_valid;
alter table public.classes add constraint classes_age_range_valid check (
  (min_age_months is null and max_age_months is null)
  or (min_age_months >= 0 and max_age_months >= min_age_months and max_age_months <= 216)
);

comment on column public.classes.average_year is 'DEPRECATED — replaced by min_age_months/max_age_months; no longer written by the app.';
comment on column public.classes.min_age_months is 'Youngest admitted age, in completed months (inclusive).';
comment on column public.classes.max_age_months is 'Oldest admitted age, in completed months (inclusive).';
