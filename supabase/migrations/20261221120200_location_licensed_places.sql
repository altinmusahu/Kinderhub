-- locations.licensed_places: places in the operating licence (Bewilligung) of the location.
-- Null = not entered. The app warns when the classes of a location together offer more places
-- (sum of classes.capacity) than the licence allows, and the supervision report compares
-- licensed vs booked places per weekday. Additive. Safe to re-run.

alter table public.locations add column if not exists licensed_places integer;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'locations_licensed_places_positive') then
    alter table public.locations add constraint locations_licensed_places_positive
      check (licensed_places is null or (licensed_places > 0 and licensed_places <= 1000));
  end if;
end $$;
