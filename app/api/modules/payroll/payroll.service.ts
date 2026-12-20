import type { SessionPayload } from "@/lib/auth"
import { localToday } from "@/lib/zurich-time"
import { calculateSlip } from "@/lib/payroll/calculate"
import { renderPayslip } from "@/lib/payroll/pdf"
import { annualCsv, pain001 } from "@/lib/payroll/exports"
import { BillingRepository } from "../billing/billing.repository"
import { PayrollRepository as repo } from "./payroll.repository"
import { auditPayroll } from "./payroll.audit"
import { PayrollError, type Draft, type Language, type Payment, type RunRef, type Slip, type Terms, type Workspace } from "./payroll.types"

type Session = SessionPayload
const ids = (slips: Slip[]) => slips.map(s => s.user_id)
const missing = () => new PayrollError("Payroll record not found", 404)
async function requireRun(session: Session, ref: RunRef, status: "approved" | "draft") {
  const run = await repo.run(session.tenant_id, ref.month)
  if (!run || run.run_id !== ref.run_id) throw missing()
  if (run.status !== status) throw new PayrollError("This action requires a " + status + " run", 409)
  return run
}

async function requireCHF(tenant: string, slips: Pick<Slip, "currency_id">[]) {
  const currencies = await BillingRepository.currencies(tenant)
  const chf = new Set(currencies.filter(c => c.currency === "CHF").map(c => c.id))
  if (slips.some(s => !chf.has(s.currency_id))) throw new PayrollError("Only CHF salaries can be included in this run")
}

export const PayrollService = {
  async workspace(session: Session, month: string): Promise<Workspace> {
    const tenant = session.tenant_id
    const [run, rates, employer] = await Promise.all([repo.run(tenant, month), repo.rates(tenant, month.slice(0, 4)), repo.employer(tenant)])
    const staff = run ? [] : await repo.staff(tenant, month)
    await auditPayroll(session, "view", "payroll_run", run ? ids(run.slips) : staff.map(s => s.user_id))
    return { month, rates, staff, run, employer }
  },

  async saveTerms(session: Session, user: string, work: string, terms: Terms) {
    if (!await repo.hasWork(session.tenant_id, user, work)) throw missing()
    await auditPayroll(session, "edit", "payroll_terms", [user])
    await repo.saveTerms(session.tenant_id, user, work, terms)
  },

  async draft(session: Session, { month, entries }: Draft) {
    const tenant = session.tenant_id
    const [staff, rates, employer] = await Promise.all([repo.staff(tenant, month), repo.rates(tenant, month.slice(0, 4)), repo.employer(tenant)])
    if (!rates.confirmed) throw new PayrollError("Confirm this year's payroll rates first")
    if (!employer) throw new PayrollError("Set the employer name before drafting payroll")
    const byId = new Map(staff.map(s => [s.user_id, s]))
    if (entries.some(e => !byId.has(e.user_id))) throw missing()
    await auditPayroll(session, "edit", "payroll_run", entries.map(e => e.user_id))
    const slips: Slip[] = []
    for (let i = 0; i < entries.length; i += 8) {
      const batch = await Promise.all(entries.slice(i, i + 8).map(async e => {
        const person = byId.get(e.user_id)!
        if (person.terms && !person.salary) throw new PayrollError("Add a salary for each selected employee")
        const basis = person.terms ? await repo.basis(tenant, e.user_id, month, e.hours) : null
        return { id: crypto.randomUUID(), pdf_document_id: null, ...calculateSlip(month, employer, person, basis, e, rates) }
      }))
      slips.push(...batch)
    }
    await requireCHF(tenant, slips)
    return repo.create(tenant, month, rates, slips)
  },

  async discard(session: Session, ref: RunRef) {
    const run = await requireRun(session, ref, "draft")
    await auditPayroll(session, "edit", "payroll_run", ids(run.slips))
    await repo.discard(session.tenant_id, run.run_id)
  },

  async approve(session: Session, ref: RunRef) {
    const tenant = session.tenant_id
    const run = await requireRun(session, ref, "draft")
    if (!run.slips.length) throw new PayrollError("Cannot approve an empty run")
    await auditPayroll(session, "edit", "payroll_run", ids(run.slips))
    const current = await repo.rates(tenant, run.month.slice(0, 4))
    if (!current.confirmed || JSON.stringify(current) !== JSON.stringify(run.rates_snapshot))
      throw new PayrollError("Rates changed. Discard and recalculate this draft.", 409)
    // Archive one canonical PDF per slip before locking the run. A retry
    // resumes any interrupted batch. Draft documents are never downloadable.
    const pending = run.slips.filter(s => !s.pdf_document_id)
    // Archived in each employee's language (their preference, else the organisation's default).
    const languages = pending.length ? await repo.slipLanguages(tenant, pending.map(s => s.user_id)) : new Map<string, Language>()
    for (let i = 0; i < pending.length; i += 5) {
      await Promise.all(pending.slice(i, i + 5).map(async s => {
        const language = languages.get(s.user_id) ?? "de"
        return repo.storePdf(tenant, s, await renderPayslip(s, language), language)
      }))
    }
    await repo.approve(tenant, run.run_id, session.sub)
  },

  async personal(session: Session, year: string) {
    await auditPayroll(session, "view", "payslip", [session.sub])
    return repo.personal(session.tenant_id, session.sub, year)
  },

  /** language null = the employee's own language. The archived copy is served when it is in that language. */
  async pdf(session: Session, id: string, requested: Language | null, viewAll: boolean) {
    const slip = await repo.approvedSlip(session.tenant_id, id, viewAll ? undefined : session.sub)
    if (!slip || (!viewAll && slip.user_id !== session.sub)) throw missing()
    await auditPayroll(session, "export", "payslip", [slip.user_id])
    const language = requested ?? (await repo.slipLanguages(session.tenant_id, [slip.user_id])).get(slip.user_id) ?? "de"
    if (slip.pdf_document_id) {
      const archived = await repo.download(session.tenant_id, slip)
      if (archived.language === language) return { pdf: archived.pdf, language }
    }
    return { pdf: await renderPayslip(slip, language), language }
  },

  async annual(session: Session, year: string) {
    const rows = await repo.annual(session.tenant_id, year)
    if (!rows.length) throw new PayrollError("No approved payroll for this year", 404)
    await auditPayroll(session, "export", "payroll_annual", rows.map(r => r.user_id))
    const names = await repo.names(session.tenant_id, [...new Set(rows.map(r => r.user_id))])
    const currencies = await BillingRepository.currencies(session.tenant_id)
    return annualCsv(year, rows, names, new Map(currencies.map(c => [c.id, c.currency])))
  },

  async payment(session: Session, input: Payment) {
    if (input.execution_date < localToday()) throw new PayrollError("Choose today or a future payment date")
    const run = await requireRun(session, input, "approved")
    await auditPayroll(session, "export", "payroll_payment", ids(run.slips))
    await requireCHF(session.tenant_id, run.slips)
    return pain001(run, input)
  },
}
