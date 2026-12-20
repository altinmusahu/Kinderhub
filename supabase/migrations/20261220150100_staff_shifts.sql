-- Planned staff shifts (weekly roster per location). New table: nothing existing models when a
-- staff member works (work_tracking = employment record, leave_requests = absences).
--
--   status      'planned' | 'confirmed' | 'cancelled' (Zod: SHIFT_STATUSES). Cancelled shifts
--               stay for the record and are ignored by the ratio engine.
--   class_id    null = works across the location (floater): counts for the location's ratio,
--               not for a single class.
--   break_minutes  unpaid break inside the shift. The ratio engine places it in the middle of
--               the shift, on a 30-minute boundary.
-- Times are timestamptz; the app shows and enters them in Europe/Zurich.
-- Approved leave on the shift's day blocks it, pending leave warns (service, not SQL).

create table if not exists public.staff_shifts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  user_id uuid not null references public.users(id) on delete cascade,
  location_id uuid not null references public.locations(id),
  class_id uuid references public.classes(id) on delete set null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  break_minutes integer not null default 0,
  status text not null default 'planned',
  notes text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint staff_shifts_times check (ends_at > starts_at and ends_at - starts_at <= interval '16 hours'),
  constraint staff_shifts_break check (break_minutes >= 0 and break_minutes * interval '1 minute' < ends_at - starts_at)
);

create index if not exists staff_shifts_tenant_location_start_idx on public.staff_shifts (tenant_id, location_id, starts_at);
create index if not exists staff_shifts_tenant_user_start_idx on public.staff_shifts (tenant_id, user_id, starts_at);
create index if not exists staff_shifts_tenant_class_start_idx on public.staff_shifts (tenant_id, class_id, starts_at);
