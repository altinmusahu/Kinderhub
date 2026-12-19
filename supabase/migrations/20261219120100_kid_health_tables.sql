-- Structured child health records (sensitive personal data under nFADP). Read only through the
-- kid_health module, behind the "kid_health" permission; every view, edit and export writes
-- kid_health_access_log. Category/severity/type/action values are validated with Zod.
-- Replaces the free-text kids.allergy / kids.special columns (empty on live; no longer read or
-- written by the app, kept for now). Safe to re-run.

create table if not exists public.kid_allergies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  kid_id uuid not null references public.kids(id) on delete cascade,
  allergen text not null,
  allergen_category text not null,      -- peanut | tree_nut | milk | egg | gluten | soy | fish | shellfish | sesame | other
  severity text not null,               -- mild | moderate | severe | anaphylaxis
  reaction text,
  action_plan text,
  has_epipen boolean not null default false,
  verified_by_doctor boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists kid_allergies_tenant_kid_idx on public.kid_allergies (tenant_id, kid_id);

create table if not exists public.kid_medical_notes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  kid_id uuid not null references public.kids(id) on delete cascade,
  type text not null,                   -- condition | dietary | other
  title text not null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists kid_medical_notes_tenant_kid_idx on public.kid_medical_notes (tenant_id, kid_id);

create table if not exists public.kid_medication_plans (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  kid_id uuid not null references public.kids(id) on delete cascade,
  name text not null,
  dose text not null,
  route text,                           -- e.g. oral, inhaled, topical
  schedule_text text,
  as_needed boolean not null default false,
  reason text,
  start_date date not null default current_date,
  end_date date,
  authorised_by_parent_id uuid references public.parents(id) on delete set null,
  authorisation_doc_id uuid references public.documents(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kid_medication_plans_dates_valid check (end_date is null or end_date >= start_date)
);
create index if not exists kid_medication_plans_tenant_kid_idx on public.kid_medication_plans (tenant_id, kid_id);

-- Administration records. A plan with records can't be deleted (end it instead), so the
-- history of what was given is never lost.
create table if not exists public.kid_medication_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  plan_id uuid not null references public.kid_medication_plans(id) on delete restrict,
  kid_id uuid not null references public.kids(id) on delete cascade,
  given_at timestamptz not null default now(),
  dose_given text not null,
  given_by_user_id uuid not null references public.users(id),
  witnessed_by_user_id uuid references public.users(id),
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists kid_medication_logs_tenant_plan_idx on public.kid_medication_logs (tenant_id, plan_id, given_at desc);

create table if not exists public.kid_health_access_log (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  kid_id uuid not null references public.kids(id) on delete cascade,
  user_id uuid not null references public.users(id),
  action text not null,                 -- view | edit | export
  context text,                         -- profile | class_roster | menu | allergy_sheet | health_export
  created_at timestamptz not null default now()
);
create index if not exists kid_health_access_log_tenant_kid_idx on public.kid_health_access_log (tenant_id, kid_id, created_at desc);

-- Carry over the reads recorded by the interim log (one row per child). The interim table is
-- left in place and no longer written.
insert into public.kid_health_access_log (tenant_id, kid_id, user_id, action, context, created_at)
select s.tenant_id, k.kid_id, s.user_id, 'view', s.context, s.created_at
from public.sensitive_data_access_log s
cross join lateral unnest(s.kid_ids) as k(kid_id)
where s.resource = 'health'
  and exists (select 1 from public.kids where id = k.kid_id)
  and not exists (
    select 1 from public.kid_health_access_log l
    where l.kid_id = k.kid_id and l.user_id = s.user_id and l.created_at = s.created_at
  );
