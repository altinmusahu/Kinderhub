-- AI Assistant (Level 1: product guide) — conversation log, feedback and quota tracking.
-- Tenant isolation is application-layer (every query filters by tenant_id); no RLS, like the rest of the schema.
-- Text "enums" (role, feedback) are validated with Zod in app/api/modules/ai_assistant/ai_assistant.validation.ts.

create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  user_id uuid not null references public.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  role text not null,                 -- 'user' | 'assistant'
  content text not null,              -- user text is stored AFTER email/phone masking
  knowledge_ids text[],               -- knowledge entries the answer used (from show_link + cite_knowledge)
  links jsonb,                        -- resolved deep links shown with the answer: [{ knowledge_id, label, href }]
  redacted_count int not null default 0, -- how many emails/phone numbers were masked in a user message
  feedback text,                      -- 'up' | 'down' | null
  feedback_comment text,
  input_tokens int,
  output_tokens int,
  cache_read_tokens int,
  cache_creation_tokens int,
  model text,
  created_at timestamptz not null default now()
);

create index if not exists ai_messages_tenant_created_idx on public.ai_messages (tenant_id, created_at);
create index if not exists ai_messages_conversation_created_idx on public.ai_messages (conversation_id, created_at);
create index if not exists ai_conversations_tenant_user_created_idx on public.ai_conversations (tenant_id, user_id, created_at desc);

-- Lock the tables down for the public Data API (publishable key).
-- The app uses the service-role key, which bypasses RLS, so tenant isolation stays in application code.
alter table public.ai_conversations enable row level security;
alter table public.ai_messages      enable row level security;