-- documents.category: custody | id | medical | contract | other (Zod; null = uncategorised).
-- "Custody file uploaded" is now derived from documents with category 'custody' instead of the
-- parents.has_legal_custody_file_uploaded flag (dropped in 20261219139900_drop_legacy.sql).
-- Safe to re-run.

alter table public.documents add column if not exists category text;

-- The custody upload stored the file with parent_id = the first custodian and then set the flag,
-- so a document attached to a flagged parent is the custody file. Where a flagged parent has
-- several documents the newest one is taken.
update public.documents d
set category = 'custody'
where d.category is null
  and d.id in (
    select distinct on (p.id) doc.id
    from public.parents p
    join public.documents doc on doc.parent_id = p.id and doc.tenant_id = p.tenant_id
    where p.has_legal_custody_file_uploaded is true
    order by p.id, doc.created_at desc, doc.id
  );

-- Report flagged parents whose custody document can't be identified: the warning comes back
-- for them until a custody document is uploaded.
do $$
declare r record;
begin
  for r in
    select p.id, p.family_id from public.parents p
    where p.has_legal_custody_file_uploaded is true
      and not exists (select 1 from public.documents d where d.parent_id = p.id and d.category = 'custody')
      and not exists (select 1 from public.documents d where d.family_id = p.family_id and d.parent_id is null and d.category = 'custody')
  loop
    raise notice 'custody flag set but no custody document found: parent_id=% family_id=%', r.id, r.family_id;
  end loop;
end $$;

create index if not exists documents_custody_idx on public.documents (tenant_id, family_id) where category = 'custody';
