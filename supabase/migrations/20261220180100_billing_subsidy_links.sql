-- Links invoice lines to subsidies (run after 20261220180000_subsidies.sql).
--   billing_lines.kid_subsidy_id:    the decision a 'subsidy' line comes from — on the parent's
--                                    invoice (negative) and on the programme's invoice (positive).
--   billing_lines.source_billing_id: on a programme invoice line, the family invoice that carries
--                                    the matching deduction (voiding / deleting that invoice takes
--                                    the line off a draft programme invoice).
-- At most one DRAFT programme invoice per programme and month; once it is issued, a later
-- run (more families) adds a supplementary invoice for the same month.
-- Additive only: backward compatible.

begin;

alter table public.billing_lines
  add column if not exists kid_subsidy_id uuid references public.kid_subsidies(id) on delete set null,
  add column if not exists source_billing_id uuid references public.billing(id) on delete set null;

create index if not exists billing_lines_kid_subsidy_idx on public.billing_lines (tenant_id, kid_subsidy_id) where kid_subsidy_id is not null;
create index if not exists billing_lines_source_billing_idx on public.billing_lines (tenant_id, source_billing_id) where source_billing_id is not null;

create unique index if not exists billing_program_draft_period_idx
  on public.billing (tenant_id, payer_id, period_start)
  where payer_type = 'subsidy_program' and status = 'draft' and period_start is not null and payer_id is not null;

commit;
