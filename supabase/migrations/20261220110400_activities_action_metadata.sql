-- activities.action: machine-readable verb ('added', 'updated', 'signed'…; Zod), so feeds and
-- reports don't have to parse the rendered sentence. activities.metadata: small structured
-- details (ids, old/new status). Never sensitive data (D6). Both nullable: older rows keep null.
-- Written by logActivity(). Additive. Safe to re-run.

alter table public.activities add column if not exists action text;
alter table public.activities add column if not exists metadata jsonb;
