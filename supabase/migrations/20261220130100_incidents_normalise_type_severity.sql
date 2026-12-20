-- incidents.incident_type → injury | illness | behaviour | allergy_reaction | medication_error |
-- near_miss | other, and incidents.severity → minor | moderate | serious (validated with Zod).
-- Same mapping as normaliseIncidentType / normaliseSeverity in incidents.validation.ts.
-- Anything unrecognised becomes 'other' (type) / 'moderate' (severity) — check the preview first.
-- Safe to re-run: run it again after the deploy to catch rows the old form wrote in between
-- (the new code already reads those through the same mapping).
--
-- STEP 1 — PREVIEW (run on its own; changes nothing): every distinct current value, how many
-- rows have it, and what it becomes.

select 'incident_type' as field, incident_type as current_value, count(*) as rows,
  case
    when lower(regexp_replace(btrim(incident_type), '[\s-]+', '_', 'g')) in
         ('injury', 'illness', 'behaviour', 'allergy_reaction', 'medication_error', 'near_miss', 'other')
      then lower(regexp_replace(btrim(incident_type), '[\s-]+', '_', 'g'))
    when lower(regexp_replace(btrim(incident_type), '[\s-]+', '_', 'g')) = 'behavior' then 'behaviour'
    when lower(regexp_replace(btrim(incident_type), '[\s-]+', '_', 'g')) in ('allergic_reaction', 'allergy') then 'allergy_reaction'
    when lower(regexp_replace(btrim(incident_type), '[\s-]+', '_', 'g')) = 'medication' then 'medication_error'
    when lower(regexp_replace(btrim(incident_type), '[\s-]+', '_', 'g')) = 'nearmiss' then 'near_miss'
    else 'other'
  end as becomes
from public.incidents group by incident_type
union all
select 'severity', severity, count(*),
  case
    when lower(btrim(severity)) in ('minor', 'moderate', 'serious') then lower(btrim(severity))
    when lower(btrim(severity)) = 'low' then 'minor'
    when lower(btrim(severity)) = 'medium' then 'moderate'
    when lower(btrim(severity)) in ('high', 'critical', 'severe') then 'serious'
    else 'moderate'
  end
from public.incidents group by severity
order by 1, 2;

-- STEP 2 — run the whole file.

begin;

update public.incidents
set incident_type = case
    when lower(regexp_replace(btrim(incident_type), '[\s-]+', '_', 'g')) in
         ('injury', 'illness', 'behaviour', 'allergy_reaction', 'medication_error', 'near_miss', 'other')
      then lower(regexp_replace(btrim(incident_type), '[\s-]+', '_', 'g'))
    when lower(regexp_replace(btrim(incident_type), '[\s-]+', '_', 'g')) = 'behavior' then 'behaviour'
    when lower(regexp_replace(btrim(incident_type), '[\s-]+', '_', 'g')) in ('allergic_reaction', 'allergy') then 'allergy_reaction'
    when lower(regexp_replace(btrim(incident_type), '[\s-]+', '_', 'g')) = 'medication' then 'medication_error'
    when lower(regexp_replace(btrim(incident_type), '[\s-]+', '_', 'g')) = 'nearmiss' then 'near_miss'
    else 'other'
  end
where incident_type is null
   or incident_type not in ('injury', 'illness', 'behaviour', 'allergy_reaction', 'medication_error', 'near_miss', 'other');

update public.incidents
set severity = case
    when lower(btrim(severity)) in ('minor', 'moderate', 'serious') then lower(btrim(severity))
    when lower(btrim(severity)) = 'low' then 'minor'
    when lower(btrim(severity)) = 'medium' then 'moderate'
    when lower(btrim(severity)) in ('high', 'critical', 'severe') then 'serious'
    else 'moderate'
  end
where severity is null or severity not in ('minor', 'moderate', 'serious');

commit;
