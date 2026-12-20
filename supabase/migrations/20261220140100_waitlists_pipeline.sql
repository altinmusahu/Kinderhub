-- The enrollment pipeline is the existing waitlists table, extended (no new applicant table).
-- class_id becomes nullable: an enquiry may not have a class yet. Stage is a text enum validated
-- with Zod (WAITLIST_STAGES). desired_days uses the same weekday keys as classes.schedule
-- ("Monday" … "Sunday") with values 'full' | 'half_am' | 'half_pm' | 'none'.
-- priority_score is the computed score (weights in tenant_settings 'enrollment.priority_weights')
-- stored on every write, so lists can sort on it; the page shows the live breakdown.
-- Existing rows become stage 'enquiry'. Additive. Safe to re-run.

alter table public.waitlists alter column class_id drop not null;

alter table public.waitlists add column if not exists stage text not null default 'enquiry';
alter table public.waitlists add column if not exists desired_start_date date;
alter table public.waitlists add column if not exists desired_days jsonb;
alter table public.waitlists add column if not exists location_id uuid references public.locations(id) on delete set null;
alter table public.waitlists add column if not exists source text;
alter table public.waitlists add column if not exists sibling_enrolled boolean not null default false;
alter table public.waitlists add column if not exists employer_partner boolean not null default false;
alter table public.waitlists add column if not exists priority_score integer not null default 0;
alter table public.waitlists add column if not exists notes text;
alter table public.waitlists add column if not exists updated_at timestamptz not null default now();

create index if not exists waitlists_tenant_stage_idx on public.waitlists (tenant_id, stage);
create index if not exists waitlists_tenant_class_idx on public.waitlists (tenant_id, class_id);
create index if not exists waitlists_tenant_kid_idx on public.waitlists (tenant_id, kid_id);
