-- Diet is read and written only through kid_diet. kid_medical_notes type 'dietary' was a second
-- diet path, shown on the Overview to anyone who could see the child, without kid_health and
-- without a sensitive_data_access_log row. The code no longer reads them that way or lets staff
-- create them; this retypes the existing ones to 'condition', so they stay health data (kid_health
-- permission, every view logged) and nothing is lost. The title gets a "Diet: " prefix so staff can
-- still tell them apart. Diet preferences for the kitchen (vegetarian, no pork…) belong in kid_diet.
--
-- STEP 1 — PREVIEW. Run the SELECT below on its own first. It shows only ids, kid and dates —
-- no health text. Look at a row's content on that child's Health tab if needed.

select n.id, n.tenant_id, n.kid_id, n.created_at, n.updated_at
from public.kid_medical_notes n
where n.type = 'dietary'
order by n.tenant_id, n.kid_id, n.created_at;

-- STEP 2 — run the whole file. Safe to re-run (a second run finds no 'dietary' rows).

begin;

update public.kid_medical_notes
set type = 'condition',
    title = left('Diet: ' || title, 160),
    updated_at = now()
where type = 'dietary';

commit;
