-- Language per person: users.preferred_language (staff UI + payslips) and
-- parents.preferred_language (invoices, incident reports, consent forms, contracts).
-- Null = use the organisation's default (tenant_settings 'i18n', default 'de').
-- Values: 'de' | 'fr' | 'it' | 'en' (Zod: APP_LANGUAGES in lib/locale.ts). Formatting follows
-- de-CH / fr-CH / it-CH / en-CH. Additive, no backfill needed. Safe to re-run.

alter table public.users add column if not exists preferred_language text;
alter table public.parents add column if not exists preferred_language text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'users_preferred_language_valid') then
    alter table public.users add constraint users_preferred_language_valid
      check (preferred_language is null or preferred_language in ('de', 'fr', 'it', 'en'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'parents_preferred_language_valid') then
    alter table public.parents add constraint parents_preferred_language_valid
      check (preferred_language is null or preferred_language in ('de', 'fr', 'it', 'en'));
  end if;
end $$;
