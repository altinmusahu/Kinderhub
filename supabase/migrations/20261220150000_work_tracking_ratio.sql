-- Staff ratios: who counts. Extends work_tracking (the current row of a staff member is the one
-- with end_date null; the row valid on a date is start_date <= date and (end_date is null or
-- end_date >= date)). Additive only.
--
--   qualification_level   'qualified' | 'in_training' | 'assistant' | 'intern' | 'other'
--                         (Zod: QUALIFICATION_LEVELS). Null = not set yet: the ratio engine counts
--                         the person as one staff member but never as the qualified one, and the
--                         roster flags them so the Kita fills it in.
--   counts_toward_ratio   false for kitchen, admin, cleaning… Default true (as today: everyone on
--                         a shift is counted).
--   employment_percentage 1–100 (Pensum). Shown on the roster; not used by the ratio itself.

alter table public.work_tracking add column if not exists qualification_level text;
alter table public.work_tracking add column if not exists counts_toward_ratio boolean not null default true;
alter table public.work_tracking add column if not exists employment_percentage numeric(5,2);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'work_tracking_employment_percentage_range') then
    alter table public.work_tracking add constraint work_tracking_employment_percentage_range
      check (employment_percentage is null or (employment_percentage > 0 and employment_percentage <= 100));
  end if;
end $$;

create index if not exists work_tracking_tenant_user_idx on public.work_tracking (tenant_id, user_id);
