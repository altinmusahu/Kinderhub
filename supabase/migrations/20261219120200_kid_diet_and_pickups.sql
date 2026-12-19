-- Dietary preferences (not health data: shown to anyone who can see the child), emergency
-- contacts, authorised pickups and pickup restrictions. Safe to re-run.

create table if not exists public.kid_diet (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  kid_id uuid not null unique references public.kids(id) on delete cascade,
  preferences text[] not null default '{}',   -- vegetarian | vegan | no_pork | no_beef | halal | kosher (Zod)
  notes text,
  updated_by uuid references public.users(id),
  updated_at timestamptz not null default now()
);

create table if not exists public.kid_emergency_contacts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  kid_id uuid not null references public.kids(id) on delete cascade,
  name text not null,
  relation text,
  phone text not null,
  priority integer not null default 1,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists kid_emergency_contacts_tenant_kid_idx on public.kid_emergency_contacts (tenant_id, kid_id, priority);

-- Photo lives in the private "documents" bucket under pickups/<tenant>/<kid>/…, served via signed URLs.
create table if not exists public.kid_authorised_pickups (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  kid_id uuid not null references public.kids(id) on delete cascade,
  name text not null,
  relation text,
  phone text,
  photo_path text,
  id_check_note text,
  valid_from date not null default current_date,
  valid_until date,
  created_by_parent_id uuid references public.parents(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kid_authorised_pickups_dates_valid check (valid_until is null or valid_until >= valid_from)
);
create index if not exists kid_authorised_pickups_tenant_kid_idx on public.kid_authorised_pickups (tenant_id, kid_id);

-- A person who must NOT collect the child. parent_id set → that guardian is no longer an
-- implicit pickup. Shown as a red banner on the profile and at check-out.
create table if not exists public.kid_pickup_restrictions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  kid_id uuid not null references public.kids(id) on delete cascade,
  person_name text not null,
  parent_id uuid references public.parents(id) on delete set null,
  note text,
  document_id uuid references public.documents(id) on delete set null,
  created_by uuid references public.users(id),
  created_at timestamptz not null default now()
);
create index if not exists kid_pickup_restrictions_tenant_kid_idx on public.kid_pickup_restrictions (tenant_id, kid_id);
