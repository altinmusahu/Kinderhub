-- kids.allergy / kids.special (free text) duplicate kid_allergies / kid_medical_notes. Copy each
-- non-empty value into kid_medical_notes as a 'legacy_allergy' / 'legacy_special' note for staff
-- to review (no allergen category or severity is guessed), then empty the source value. Emptying
-- it means a re-run can't re-import a note staff have since converted, and the final drop
-- (20261219139900_drop_legacy.sql) can check nothing was left behind. The app no longer reads or
-- writes these columns. Safe to re-run.

begin;

insert into public.kid_medical_notes (tenant_id, kid_id, type, title, notes)
select k.tenant_id, k.id, 'legacy_allergy', 'Imported from previous field', btrim(k.allergy)
from public.kids k
where nullif(btrim(k.allergy), '') is not null;

insert into public.kid_medical_notes (tenant_id, kid_id, type, title, notes)
select k.tenant_id, k.id, 'legacy_special', 'Imported from previous field', btrim(k.special)
from public.kids k
where nullif(btrim(k.special), '') is not null;

update public.kids set allergy = null where allergy is not null;
update public.kids set special = null where special is not null;

commit;
