-- notifications.dedupe_key: lets scheduled jobs (e.g. the daily compliance check) run twice
-- without notifying or emailing twice. Null for ordinary notifications (nulls never collide).
-- Additive. Safe to re-run.

alter table public.notifications add column if not exists dedupe_key text;

create unique index if not exists notifications_tenant_dedupe_key_idx
  on public.notifications (tenant_id, dedupe_key);
