-- parents.personal_number is the optional "External reference" (never an AHV number — enforced
-- by Zod). It was still NOT NULL, so adding a parent without one failed. Safe to re-run.
alter table public.parents alter column personal_number drop not null;
update public.parents set personal_number = null where btrim(personal_number) = '';
