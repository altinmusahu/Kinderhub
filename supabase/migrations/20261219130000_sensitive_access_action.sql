-- One access log for all sensitive data: sensitive_data_access_log. kid_health_access_log is
-- folded into it here and dropped later (20261219139900_drop_legacy.sql, run only after
-- confirmation). Safe to re-run.

alter table public.sensitive_data_access_log
  add column if not exists action text not null default 'view'; -- view | edit | export (Zod)

-- One row per kid_health_access_log row. Rows that the earlier migration
-- (20261219120100_kid_health_tables.sql) copied *from* this table (resource 'health') are
-- skipped, as are rows already copied by a previous run of this migration.
insert into public.sensitive_data_access_log
  (tenant_id, user_id, resource, action, context, subject_type, subject_id, kid_ids, created_at)
select l.tenant_id, l.user_id, 'kid_health', l.action, coalesce(l.context, l.action), 'kid', l.kid_id, array[l.kid_id], l.created_at
from public.kid_health_access_log l
where not exists (
  select 1 from public.sensitive_data_access_log s
  where s.user_id = l.user_id
    and s.created_at = l.created_at
    and s.kid_ids @> array[l.kid_id]
    and s.resource in ('kid_health', 'health')
);
