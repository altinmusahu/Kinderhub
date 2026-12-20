-- contract_templates.language: one row per template and language, in the same table (a German and
-- a French "Betreuungsvertrag" are two rows with the same type). Contracts are rendered with the
-- template's language (dates, weekdays, amounts). Existing templates were written for Swiss-German
-- Kitas: they become 'de' via the column default — change any French/Italian ones in
-- Settings → Contract templates.
-- Values: 'de' | 'fr' | 'it' | 'en' (Zod). Additive. Safe to re-run.

alter table public.contract_templates add column if not exists language text not null default 'de';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'contract_templates_language_valid') then
    alter table public.contract_templates add constraint contract_templates_language_valid
      check (language in ('de', 'fr', 'it', 'en'));
  end if;
end $$;

create index if not exists contract_templates_tenant_type_language_idx
  on public.contract_templates (tenant_id, type, language);
