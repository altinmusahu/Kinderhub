-- Check-out records who collected the child (a guardian or an authorised pickup), and menu
-- cells carry the allergen categories of the dish. Safe to re-run.

alter table public.kid_attendance add column if not exists picked_up_by_type text;  -- guardian | authorised_pickup (Zod)
alter table public.kid_attendance add column if not exists picked_up_by_id uuid;    -- parents.id or kid_authorised_pickups.id
alter table public.kid_attendance add column if not exists picked_up_by_name text;  -- snapshot at check-out

alter table public.class_menus add column if not exists allergen_categories text[] not null default '{}';
