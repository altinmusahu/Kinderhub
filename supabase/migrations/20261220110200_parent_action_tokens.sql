-- parent_action_tokens: single-use links sent to a parent (/p/<token>) to sign a contract,
-- acknowledge an incident or give consent. Only the SHA-256 hash of the token is stored; the
-- token itself exists only in the link. Used once (used_at set atomically by
-- ParentActionTokensService.consume()), and never after expires_at.
-- purpose: contract_sign | incident_ack | consent (Zod). entity_type/entity_id: the record the
-- action is about (e.g. 'contract' + contracts.id). Additive. Safe to re-run.

create table if not exists public.parent_action_tokens (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  parent_id uuid not null references public.parents(id) on delete cascade,
  purpose text not null,
  entity_type text not null,
  entity_id uuid not null,
  token_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  used_ip text,
  used_user_agent text,
  created_at timestamptz not null default now(),
  constraint parent_action_tokens_token_hash_unique unique (token_hash),
  constraint parent_action_tokens_used_consistent check (used_at is not null or (used_ip is null and used_user_agent is null))
);

create index if not exists parent_action_tokens_tenant_entity_idx
  on public.parent_action_tokens (tenant_id, entity_type, entity_id);
