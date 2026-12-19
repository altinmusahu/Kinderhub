-- Audit trail for enrolling a child whose age is outside the class range. Written only when a
-- user with classes:edit ticks "Override age range" and gives a reason
-- (ClassEnrollmentService.enroll). Tenant isolation is application-layer, like the rest of the schema.

create table if not exists public.class_enrollment_overrides (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  class_id uuid not null references public.classes(id) on delete cascade,
  kid_id uuid not null references public.kids(id) on delete cascade,
  override_type text not null default 'age_range', -- 'age_range' (validated with Zod)
  reason text not null,
  kid_age_months integer,
  min_age_months integer,
  max_age_months integer,
  reference_date date not null,
  created_by uuid not null references public.users(id),
  created_at timestamptz not null default now()
);

create index if not exists class_enrollment_overrides_tenant_class_idx
  on public.class_enrollment_overrides (tenant_id, class_id);
create index if not exists class_enrollment_overrides_tenant_kid_idx
  on public.class_enrollment_overrides (tenant_id, kid_id);
