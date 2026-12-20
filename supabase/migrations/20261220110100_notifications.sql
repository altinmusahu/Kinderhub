-- notifications: in-app messages for one user (user_id) or for everyone with a role (role_id).
-- Exactly one of the two is set. A role notification is one shared row: read_at means "someone
-- with that role has seen / handled it". type is validated with Zod (NOTIFICATION_TYPES).
-- title/body never carry sensitive data (health, child protection, payroll): name the record,
-- link it via entity_type/entity_id, and let the target page apply its own permission checks.
-- Additive. Safe to re-run.

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  user_id uuid references public.users(id) on delete cascade,
  role_id uuid references public.roles(id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  entity_type text,
  entity_id uuid,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  constraint notifications_one_recipient check ((user_id is null) <> (role_id is null))
);

-- Bell: unread count + newest first, per user and per role.
create index if not exists notifications_tenant_user_idx
  on public.notifications (tenant_id, user_id, created_at desc) where user_id is not null;
create index if not exists notifications_tenant_role_idx
  on public.notifications (tenant_id, role_id, created_at desc) where role_id is not null;
