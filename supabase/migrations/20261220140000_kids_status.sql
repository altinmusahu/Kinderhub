-- Prospects are real rows: kids.status = 'prospect' | 'enrolled' | 'left' (Zod: KID_STATUSES).
-- No separate applicant entity. families.status is free text validated in code; 'Prospect' is
-- now one of its values (FAMILY_STATUSES), so it needs no schema change.
-- Additive. Safe to re-run.

alter table public.kids add column if not exists status text not null default 'enrolled';

-- Preview: children with no class who are on a waitlist. They are applicants, not enrolled
-- children, and become 'prospect' below.
select k.id, k.firstname, k.lastname, k.tenant_id
from public.kids k
where k.class_id is null
  and k.status = 'enrolled'
  and exists (select 1 from public.waitlists w where w.kid_id = k.id and w.tenant_id = k.tenant_id);

update public.kids k
set status = 'prospect'
where k.class_id is null
  and k.status = 'enrolled'
  and exists (select 1 from public.waitlists w where w.kid_id = k.id and w.tenant_id = k.tenant_id);

create index if not exists kids_tenant_status_idx on public.kids (tenant_id, status);
