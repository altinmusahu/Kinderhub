-- tenant_settings: one row per (tenant, key); value is jsonb. Every key has a Zod schema and a
-- default in code (lib/tenant-settings/registry.ts): a missing row means "use the default", so
-- nothing needs seeding. Writes go through TenantSettingsService.set() (validated). Additive.
-- Safe to re-run.

create table if not exists public.tenant_settings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  key text not null,                                   -- a key of TENANT_SETTINGS (Zod)
  value jsonb not null,
  updated_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint tenant_settings_tenant_key_unique unique (tenant_id, key)
);
