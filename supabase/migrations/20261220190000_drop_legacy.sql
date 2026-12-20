-- FINAL CLEANUP — DO NOT RUN until confirmed. Not backward compatible: only run once the code
-- that no longer reads or writes these is deployed everywhere. Drops only (plus guards that
-- refuse to drop data that wasn't carried over); run it last, on its own.
-- (Renamed from 20261219139900_drop_legacy.sql, which was never run, so it sorts after the
-- 20261220* migrations.)
--
-- Drops: table kid_health_access_log, kids.allergy, kids.special,
--        parents.has_legal_custody_file_uploaded. No app code reads or writes any of them
--        (parents are selected with an explicit column list, PARENT_COLUMNS).
--
-- Prerequisites (all already applied):
--   20261219130000_sensitive_access_action.sql   kid_health_access_log copied into sensitive_data_access_log
--   20261219130100_legacy_health_notes.sql       kids.allergy / kids.special copied into kid_medical_notes
--   20261219130200_documents_category.sql        custody flag replaced by documents.category = 'custody'
--
-- Rollback: recreate from 20261219120100_kid_health_tables.sql (table) and add the columns back
-- as nullable; the data itself lives on in the tables above.

begin;

-- Refuse to drop anything that wasn't carried over.
do $$
declare unmoved boolean;
begin
  if to_regclass('public.kid_health_access_log') is not null then
    execute $q$select exists (
    select 1 from public.kid_health_access_log l
    where not exists (
      select 1 from public.sensitive_data_access_log s
      where s.user_id = l.user_id and s.created_at = l.created_at and s.kid_ids @> array[l.kid_id]
    ))$q$ into unmoved;
    if unmoved then
      raise exception 'kid_health_access_log has rows not in sensitive_data_access_log — re-run 20261219130000 first';
    end if;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'kids' and column_name = 'allergy') then
    execute $q$select exists (select 1 from public.kids where nullif(btrim(allergy), '') is not null or nullif(btrim(special), '') is not null)$q$ into unmoved;
    if unmoved then
      raise exception 'kids.allergy/special still hold text — run 20261219130100 first';
    end if;
  end if;
end $$;

drop table if exists public.kid_health_access_log;
alter table public.kids drop column if exists allergy;
alter table public.kids drop column if exists special;
alter table public.parents drop column if exists has_legal_custody_file_uploaded;

commit;
