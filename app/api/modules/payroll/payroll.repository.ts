import { supabaseAdmin as db } from "@/lib/supabase-admin"
import { previousMonth } from "@/lib/payroll/calculate"
import { BillingRepository } from "../billing/billing.repository"
import { TenantSettingsRepository } from "../tenant_settings/tenant_settings.repository"
import { exampleRates, ratesSchema, runStatusSchema, termsSchema } from "./payroll.validation"
import { resolveSupported } from "@/lib/locale"
import { PAYSLIP_LANGUAGES } from "./payroll.validation"
import { PayrollError, type Language, type AnnualRow, type Basis, type PersonalSlip, type Rates, type Run, type Slip, type Staff, type Terms } from "./payroll.types"

const SLIP = "id,user_id,currency_id,gross_minor,net_minor,lines,pdf_document_id"
const WORK = "id,user_id,start_date,end_date,employment_percentage,thirteenth_salary,children_allowances,withholding_tax,withholding_canton,withholding_code"
const rateKey = (year: string) => "payroll.rates." + year
const conflict = () => new PayrollError("This run changed. Reload the month and review it again.", 409)

type Work = Terms & { id: string; user_id: string; start_date: string; end_date: string | null; employment_percentage: number | null }
type Employee = { id: string; name: string; lastname: string; is_active: boolean; work_tracking: Work[]
  salary_tracking: (NonNullable<Staff["salary"]> & { is_active: boolean })[] }

export const PayrollRepository = {
  async names(tenant: string, ids: string[]) {
    const names = new Map<string, string>()
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await db.from("users").select("id,name,lastname")
        .eq("tenant_id", tenant).in("id", ids.slice(i, i + 100))
      if (error) throw error
      for (const u of data) names.set(u.id, (u.name + " " + u.lastname).trim())
    }
    return names
  },

  async rates(tenant: string, year: string): Promise<Rates> {
    const row = await TenantSettingsRepository.findOne(tenant, rateKey(year))
    return row ? ratesSchema.parse(row.value) : structuredClone(exampleRates)
  },

  async saveRates(tenant: string, actor: string, year: string, value: Rates) {
    return TenantSettingsRepository.upsert({ tenant_id: tenant, key: rateKey(year), value, updated_by: actor })
  },

  async employer(tenant: string) {
    const legal = await BillingRepository.legalInfo(tenant)
    return legal?.legal_entity_name?.trim() || (await BillingRepository.tenantName(tenant))?.trim() || ""
  },

  async staff(tenant: string, month: string): Promise<Staff[]> {
    const currencies = new Map((await BillingRepository.currencies(tenant)).map(c => [c.id, c.currency]))
    const start = month + "-01"
    const [y, m] = month.split("-").map(Number)
    const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
    const previous = await db.from("payslips").select("id,user_id,currency_id,payroll_runs!inner(period_month,status)")
      .eq("tenant_id", tenant).eq("payroll_runs.tenant_id", tenant).eq("payroll_runs.status", "approved")
      .eq("payroll_runs.period_month", previousMonth(month) + "-01")
    if (previous.error) throw previous.error
    const last = new Map(previous.data.map(s => [s.user_id, { id: s.id, currency_id: s.currency_id }]))
    const people: Staff[] = []
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await db.from("users")
        .select(`id,name,lastname,is_active,work_tracking!work_tracking_user_id_fkey(${WORK}),salary_tracking!salary_tracking_user_id_fkey(id,date,salary,pay_period,currency_id,is_active)`)
        .eq("tenant_id", tenant).eq("work_tracking.tenant_id", tenant)
        .lte("work_tracking.start_date", end).lte("salary_tracking.date", end)
        .order("id").range(offset, offset + 99)
      if (error) throw error
      for (const u of data as unknown as Employee[]) {
        const work = u.work_tracking.filter(w => !w.end_date || w.end_date >= start)
          .sort((a,b) => b.start_date.localeCompare(a.start_date) || Number(!!a.end_date) - Number(!!b.end_date) || a.id.localeCompare(b.id))[0]
        if (!work && !last.has(u.id)) continue
        const salary = u.salary_tracking.sort((a,b) => b.date.localeCompare(a.date) ||
          Number(b.is_active) - Number(a.is_active) || a.id.localeCompare(b.id))[0]
        people.push({ user_id: u.id, active: u.is_active === true,
          currency: work && salary ? currencies.get(salary.currency_id) ?? null : null, name: (u.name + " " + u.lastname).trim(),
          work_id: work?.id ?? null, start_date: work?.start_date ?? null, end_date: work?.end_date ?? null,
          employment_percentage: work?.employment_percentage ?? null,
          terms: work ? termsSchema.parse({ thirteenth_salary: work.thirteenth_salary, children_allowances: work.children_allowances,
            withholding_tax: work.withholding_tax, withholding_code: work.withholding_code, withholding_canton: work.withholding_canton }) : null,
          salary: work && salary ? salary : null, previous: last.get(u.id) ?? null })
      }
      if (data.length < 100) break
    }
    return people.sort((a,b) => a.name.localeCompare(b.name))
  },

  async hasWork(tenant: string, user: string, work: string) {
    const { data, error } = await db.from("work_tracking").select("id,users!work_tracking_user_id_fkey!inner(id)")
      .eq("tenant_id", tenant).eq("users.tenant_id", tenant).eq("id", work).eq("user_id", user).maybeSingle()
    if (error) throw error
    return !!data
  },

  async saveTerms(tenant: string, user: string, work: string, terms: Terms) {
    const { data, error } = await db.from("work_tracking").update(terms).eq("tenant_id", tenant)
      .eq("user_id", user).eq("id", work).select("id").maybeSingle()
    if (error) throw error
    if (!data) throw conflict()
  },

  async basis(tenant: string, user: string, month: string, hours: number | null): Promise<Basis> {
    const { data, error } = await db.rpc("payroll_salary_basis", {
      p_tenant_id: tenant, p_user_id: user, p_period_month: month + "-01", p_hours: hours,
    }).maybeSingle()
    if (error || !data) throw new PayrollError("Check the effective salary, currency and paid hours")
    return data as Basis
  },

  async run(tenant: string, month: string): Promise<Run | null> {
    const { data, error } = await db.from("payroll_runs")
      .select(`id,status,approved_at,rates_snapshot,payslips(${SLIP})`)
      .eq("tenant_id", tenant).eq("payslips.tenant_id", tenant).eq("period_month", month + "-01").maybeSingle()
    if (error) throw error
    if (!data) return null
    return { run_id: data.id, month, status: runStatusSchema.parse(data.status), approved_at: data.approved_at,
      rates_snapshot: ratesSchema.parse(data.rates_snapshot), slips: data.payslips as Slip[] }
  },

  async create(tenant: string, month: string, rates: Rates, slips: Slip[]): Promise<string> {
    const { data, error } = await db.from("payroll_runs").insert({ tenant_id: tenant, period_month: month + "-01" })
      .select("id,rates_snapshot").single()
    if (error || !data) throw conflict()
    // The insert trigger locks the settings row. A changed rate must never be
    // paired with previously calculated amounts. All slips insert in one batch.
    try {
      if (JSON.stringify(ratesSchema.parse(data.rates_snapshot)) !== JSON.stringify(ratesSchema.parse(rates))) throw conflict()
      const saved = await db.from("payslips").insert(slips.map(s => ({ ...s, tenant_id: tenant, run_id: data.id })))
      if (saved.error) throw saved.error
    } catch (e) {
      // The FK prevents deleting the header if the batch committed but its response was lost.
      await db.from("payroll_runs").delete().eq("tenant_id", tenant).eq("id", data.id).eq("status", "draft")
      throw e
    }
    return data.id as string
  },

  async approve(tenant: string, runId: string, actor: string) {
    const { data, error } = await db.from("payroll_runs").update({ status: "approved", approved_by: actor })
      .eq("tenant_id", tenant).eq("id", runId).eq("status", "draft").select("id").maybeSingle()
    if (error || !data) throw conflict()
  },

  async discard(tenant: string, runId: string) {
    // The guard locks the parent and rejects deletion if approval won the race.
    const removed = await db.from("payslips").delete().eq("tenant_id", tenant).eq("run_id", runId)
      .select("id,pdf_document_id")
    if (removed.error) throw conflict()
    const { data, error } = await db.from("payroll_runs").delete().eq("tenant_id", tenant).eq("id", runId)
      .eq("status", "draft").select("id").maybeSingle()
    if (error || !data) throw conflict()
    for (const s of removed.data) if (s.pdf_document_id) await removePdf(tenant, s.id, s.pdf_document_id)
  },

  async personal(tenant: string, employee: string, year: string): Promise<PersonalSlip[]> {
    const { data, error } = await db.from("payslips").select("id,gross_minor,net_minor,payroll_runs!inner(period_month)")
      .eq("tenant_id", tenant).eq("user_id", employee).eq("payroll_runs.tenant_id", tenant)
      .eq("payroll_runs.status", "approved").gte("payroll_runs.period_month", year + "-01-01")
      .lte("payroll_runs.period_month", year + "-12-01")
    if (error) throw error
    return data.map(({ payroll_runs, ...s }) => {
      const run = Array.isArray(payroll_runs) ? payroll_runs[0] : payroll_runs
      return { ...s, month: run.period_month.slice(0, 7) }
    }).sort((a,b) => b.month.localeCompare(a.month))
  },

  async approvedSlip(tenant: string, id: string, employee?: string): Promise<Slip | null> {
    const query = db.from("payslips").select(`${SLIP},payroll_runs!inner(status)`)
      .eq("tenant_id", tenant).eq("id", id).eq("payroll_runs.tenant_id", tenant).eq("payroll_runs.status", "approved")
    if (employee) query.eq("user_id", employee)
    const { data, error } = await query.maybeSingle()
    if (error) throw error
    return data as Slip | null
  },

  async annual(tenant: string, year: string): Promise<AnnualRow[]> {
    const rows: AnnualRow[] = []
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await db.rpc("payroll_annual_totals", { p_tenant_id: tenant, p_year: Number(year) })
        .range(offset, offset + 499)
      if (error) throw error
      rows.push(...data as AnnualRow[])
      if (data.length < 500) return rows
    }
  },

  /** Each employee's payslip language: their preferred_language if it is de/fr/it, else the organisation's default. */
  async slipLanguages(tenant: string, ids: string[]): Promise<Map<string, Language>> {
    const setting = await TenantSettingsRepository.findOne(tenant, "i18n")
    const fallback = resolveSupported(PAYSLIP_LANGUAGES, (setting?.value as { default_language?: string } | null)?.default_language)
    const out = new Map<string, Language>()
    const unique = [...new Set(ids)]
    for (let i = 0; i < unique.length; i += 100) {
      const { data, error } = await db.from("users").select("id,preferred_language")
        .eq("tenant_id", tenant).in("id", unique.slice(i, i + 100))
      if (error) throw error
      for (const u of data ?? []) out.set(u.id, resolveSupported(PAYSLIP_LANGUAGES, u.preferred_language, fallback))
    }
    for (const id of unique) if (!out.has(id)) out.set(id, fallback)
    return out
  },

  /** The archived PDF is rendered once, at approval, in the employee's language (kept in the file name). */
  async storePdf(tenant: string, slip: Slip, pdf: Buffer, language: Language = "de") {
    const id = crypto.randomUUID()
    const path = `payroll/${tenant}/${slip.id}/${id}.${language}.pdf`
    const uploaded = await db.storage.from("documents").upload(path, pdf, { contentType: "application/pdf", upsert: false })
    if (uploaded.error) throw uploaded.error
    const doc = await db.from("documents").insert({ id, tenant_id: tenant, file_url: path, entity_type: "payslip", entity_id: slip.id,
      user_id: null, family_id: null, parent_id: null, kid_id: null, class_id: null, class_curriculum_id: null })
    if (doc.error) {
      await db.storage.from("documents").remove([path])
      throw doc.error
    }
    const link = await db.from("payslips").update({ pdf_document_id: id }).eq("tenant_id", tenant).eq("id", slip.id)
      .is("pdf_document_id", null).select("id").maybeSingle()
    if (link.error || !link.data) {
      await removePdf(tenant, slip.id, id)
      throw conflict()
    }
  },

  /** The archived PDF and its language (files archived before languages were kept are German). */
  async download(tenant: string, slip: Slip): Promise<{ pdf: Buffer; language: Language }> {
    const { data, error } = await db.from("documents").select("file_url").eq("tenant_id", tenant)
      .eq("entity_type", "payslip").eq("entity_id", slip.id).eq("id", slip.pdf_document_id).maybeSingle()
    const base = `payroll/${tenant}/${slip.id}/${slip.pdf_document_id}`
    const match = data?.file_url === `${base}.pdf` ? "de" : PAYSLIP_LANGUAGES.find((l) => data?.file_url === `${base}.${l}.pdf`)
    if (error || !data || !match) throw conflict()
    const file = await db.storage.from("documents").download(data.file_url)
    if (file.error) throw file.error
    return { pdf: Buffer.from(await file.data.arrayBuffer()), language: match }
  },
}

async function removePdf(tenant: string, slipId: string, docId: string) {
  const { data } = await db.from("documents").delete().eq("tenant_id", tenant)
    .eq("entity_type", "payslip").eq("entity_id", slipId).eq("id", docId).select("id").maybeSingle()
  if (data) await db.storage.from("documents").remove([`payroll/${tenant}/${slipId}/${docId}.pdf`])
}
