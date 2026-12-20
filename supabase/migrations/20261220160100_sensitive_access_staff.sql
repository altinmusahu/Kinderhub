-- sensitive_data_access_log: also record accesses to STAFF data (resource 'staff_checks', D6).
-- user_ids = staff members whose records were returned (like kid_ids for children). A row has
-- kid_ids or user_ids (or both) non-empty; the service never writes a row with neither.
-- Additive. Safe to re-run.

alter table public.sensitive_data_access_log
  add column if not exists user_ids uuid[] not null default '{}';

create index if not exists sensitive_data_access_log_user_ids_idx
  on public.sensitive_data_access_log using gin (user_ids);
