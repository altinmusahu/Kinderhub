import { supabaseAdmin } from "@/lib/supabase-admin"
import { minorToDecimalString } from "@/lib/billing/money"
import type { DraftLine, RunBooking, RunClass, RunContract, RunKid } from "@/lib/billing/run"
import type { Invoice, InvoiceLine, Payment, Tariff } from "./billing.types"

// Every query is scoped by tenant_id.

const INVOICE_COLUMNS =
  "id, tenant_id, invoice_number, family_id, amount, due_date, status, currency_id, period_start, period_end, issued_at, subtotal_minor, total_minor, paid_minor, qr_reference, pdf_document_id, reminder_level, last_reminder_at, payer_type, payer_id, updated_at, invoice_seq, invoice_seq_scope"
const LINE_COLUMNS = "id, tenant_id, billing_id, kid_id, booking_id, description, quantity, unit_price_minor, amount_minor, line_type, position, kid_subsidy_id, source_billing_id, created_at"
const PAYMENT_COLUMNS = "id, tenant_id, billing_id, family_id, amount_minor, currency_id, paid_at, method, bank_reference, source, import_key, payer_name, created_by, created_at"
const TARIFF_COLUMNS = "id, tenant_id, name, unit, price_minor, currency_id, valid_from, valid_until, location_id, age_band, income_bands, created_at, updated_at"
const BUCKET = "documents"

/**
 * billing.amount (numeric, major units) is still written so code that reads it keeps working.
 * Set to false and deploy before running the DROP file for billing.amount.
 */
export const WRITE_LEGACY_AMOUNT = true
const legacyAmount = (totalMinor: number) => (WRITE_LEGACY_AMOUNT ? { amount: Number(minorToDecimalString(totalMinor)) } : {})

const toInvoice = (r: Record<string, unknown>): Invoice => ({ ...(r as Invoice), amount: r.amount === null || r.amount === undefined ? null : Number(r.amount) })
const toLine = (r: Record<string, unknown>): InvoiceLine => ({ ...(r as InvoiceLine), quantity: Number(r.quantity) })

export class DuplicatePeriodError extends Error {}

// PostgREST caps a response (max_rows, usually 1000) and long `in` lists overflow the URL:
// big reads are paged, id lists are chunked.
const PAGE = 1000
const CHUNK = 150
type Res = { data: unknown; error: { message: string } | null }

function chunks<T>(xs: T[], n = CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n))
  return out
}

/** Every page of a query (ordered by a unique key), up to `max` rows. */
async function allPages<R>(page: (from: number, to: number) => PromiseLike<Res>, max = Number.POSITIVE_INFINITY): Promise<R[]> {
  const out: R[] = []
  for (let from = 0; from < max; from += PAGE) {
    const { data, error } = await page(from, Math.min(from + PAGE, max) - 1)
    if (error) throw new Error(error.message)
    const rows = (data ?? []) as R[]
    out.push(...rows)
    if (rows.length < PAGE) break
  }
  return out
}

/** A query per chunk of ids (each paged), concatenated. */
async function byChunks<R>(ids: string[], page: (chunk: string[], from: number, to: number) => PromiseLike<Res>): Promise<R[]> {
  const out: R[] = []
  for (const c of chunks([...new Set(ids)])) out.push(...(await allPages<R>((from, to) => page(c, from, to))))
  return out
}

export const BillingRepository = {
  // ── Invoices ────────────────────────────────────────────────────────────────────────────────
  async invoices(tenantId: string, f: { familyId?: string; statuses?: string[]; ids?: string[]; limit?: number } = {}): Promise<Invoice[]> {
    const base = () => {
      let q = supabaseAdmin.from("billing").select(INVOICE_COLUMNS).eq("tenant_id", tenantId)
      if (f.familyId) q = q.eq("family_id", f.familyId)
      if (f.statuses?.length) q = q.in("status", f.statuses)
      return q
    }
    const ordered = <Q extends ReturnType<typeof base>>(q: Q) =>
      q.order("issued_at", { ascending: false, nullsFirst: true }).order("due_date", { ascending: false, nullsFirst: false }).order("id")
    if (f.ids) {
      if (!f.ids.length) return []
      return (await byChunks<Record<string, unknown>>(f.ids, (c, from, to) => ordered(base().in("id", c)).range(from, to))).map(toInvoice)
    }
    return (await allPages<Record<string, unknown>>((from, to) => ordered(base()).range(from, to), f.limit ?? 5000)).map(toInvoice)
  },

  async invoice(tenantId: string, id: string): Promise<Invoice | null> {
    const { data, error } = await supabaseAdmin.from("billing").select(INVOICE_COLUMNS).eq("tenant_id", tenantId).eq("id", id).maybeSingle()
    if (error) throw new Error(error.message)
    return data ? toInvoice(data) : null
  },

  /** Non-void invoices of these families for a period start (the monthly run's guard). */
  async invoicedForPeriod(tenantId: string, periodStart: string): Promise<Map<string, string>> {
    const data = await allPages<{ family_id: string | null; invoice_number: string | null }>((from, to) => supabaseAdmin
      .from("billing").select("id, family_id, invoice_number, status")
      .eq("tenant_id", tenantId).eq("period_start", periodStart).eq("payer_type", "family").neq("status", "void")
      .order("id").range(from, to))
    return new Map(data.filter((r) => r.family_id).map((r) => [r.family_id as string, r.invoice_number ?? "draft"]))
  },

  async insertDraft(row: {
    tenant_id: string; family_id: string | null; payer_type: string; payer_id: string | null; currency_id: string
    period_start: string | null; period_end: string | null; due_date: string | null; subtotal_minor: number; total_minor: number
  }, lines: DraftLine[]): Promise<Invoice> {
    const { data, error } = await supabaseAdmin
      .from("billing")
      .insert([{ ...row, status: "draft", paid_minor: 0, reminder_level: 0, invoice_number: null, ...legacyAmount(row.total_minor) }])
      .select(INVOICE_COLUMNS).single()
    if (error) {
      if (error.code === "23505") throw new DuplicatePeriodError(row.payer_type === "subsidy_program" ? "This programme already has a draft invoice for this period" : "This family already has an invoice for this period")
      throw new Error(error.message)
    }
    try {
      await BillingRepository.replaceLines(row.tenant_id, data.id as string, lines)
    } catch (e) {
      await supabaseAdmin.from("billing").delete().eq("tenant_id", row.tenant_id).eq("id", data.id)
      throw e
    }
    return toInvoice(data)
  },

  async updateInvoice(tenantId: string, id: string, patch: Partial<Invoice>, onlyIf?: { status?: string[]; reminder_level?: number }): Promise<Invoice | null> {
    const body: Record<string, unknown> = { ...patch, updated_at: new Date().toISOString() }
    if (patch.total_minor !== undefined) Object.assign(body, legacyAmount(patch.total_minor))
    let q = supabaseAdmin.from("billing").update(body).eq("tenant_id", tenantId).eq("id", id)
    if (onlyIf?.status) q = q.in("status", onlyIf.status)
    if (onlyIf?.reminder_level !== undefined) q = q.eq("reminder_level", onlyIf.reminder_level)
    const { data, error } = await q.select(INVOICE_COLUMNS)
    if (error) throw new Error(error.message)
    return data?.[0] ? toInvoice(data[0]) : null
  },

  /** Drafts only (numbered invoices are protected by a trigger as well). */
  async deleteDraft(tenantId: string, id: string): Promise<boolean> {
    const { data, error } = await supabaseAdmin.from("billing").delete().eq("tenant_id", tenantId).eq("id", id).eq("status", "draft").select("id")
    if (error) throw new Error(error.message)
    return (data ?? []).length > 0
  },

  async issue(args: { tenantId: string; id: string; scope: string; prefix: string; suffix: string; pad: number; issuedAt: string }):
    Promise<{ code: "ISSUED"; seq: number; number: string } | { code: "NOT_FOUND" | "NOT_DRAFT"; status?: string }> {
    const { data, error } = await supabaseAdmin.rpc("issue_invoice", {
      p_tenant_id: args.tenantId, p_billing_id: args.id, p_scope: args.scope, p_prefix: args.prefix,
      p_suffix: args.suffix, p_pad: args.pad, p_issued_at: args.issuedAt,
    })
    if (error) throw new Error(error.message)
    return data as never
  },

  // ── Lines ───────────────────────────────────────────────────────────────────────────────────
  async lines(tenantId: string, billingIds: string[]): Promise<InvoiceLine[]> {
    if (!billingIds.length) return []
    const rows = await byChunks<Record<string, unknown>>(billingIds, (c, from, to) =>
      supabaseAdmin.from("billing_lines").select(LINE_COLUMNS).eq("tenant_id", tenantId).in("billing_id", c).order("position").order("id").range(from, to))
    return rows.map(toLine)
  },

  async replaceLines(tenantId: string, billingId: string, lines: DraftLine[]): Promise<void> {
    const del = await supabaseAdmin.from("billing_lines").delete().eq("tenant_id", tenantId).eq("billing_id", billingId)
    if (del.error) throw new Error(del.error.message)
    if (!lines.length) return
    const { error } = await supabaseAdmin.from("billing_lines").insert(lines.map((l, i) => ({
      tenant_id: tenantId, billing_id: billingId, kid_id: l.kid_id, booking_id: l.booking_id, description: l.description,
      quantity: l.quantity, unit_price_minor: l.unit_price_minor, amount_minor: l.amount_minor, line_type: l.line_type, position: i,
      kid_subsidy_id: l.kid_subsidy_id ?? null, source_billing_id: l.source_billing_id ?? null,
    })))
    if (error) throw new Error(error.message)
  },

  async addLine(tenantId: string, billingId: string, l: DraftLine, position: number): Promise<void> {
    const { error } = await supabaseAdmin.from("billing_lines").insert([{
      tenant_id: tenantId, billing_id: billingId, kid_id: l.kid_id, booking_id: l.booking_id, description: l.description,
      quantity: l.quantity, unit_price_minor: l.unit_price_minor, amount_minor: l.amount_minor, line_type: l.line_type, position,
      kid_subsidy_id: l.kid_subsidy_id ?? null, source_billing_id: l.source_billing_id ?? null,
    }])
    if (error) throw new Error(error.message)
  },

  // ── Subsidy links ─────────────────────────────────────────────────────────────────────────
  /** The programme's draft invoice for a month (at most one: billing_program_draft_period_idx). */
  async programDraft(tenantId: string, programId: string, periodStart: string): Promise<Invoice | null> {
    const { data, error } = await supabaseAdmin.from("billing").select(INVOICE_COLUMNS)
      .eq("tenant_id", tenantId).eq("payer_type", "subsidy_program").eq("payer_id", programId).eq("period_start", periodStart).eq("status", "draft")
      .maybeSingle()
    if (error) throw new Error(error.message)
    return data ? toInvoice(data) : null
  },

  /** Programme invoice lines that mirror these family invoices' deductions. */
  async linesBySource(tenantId: string, sourceBillingIds: string[]): Promise<InvoiceLine[]> {
    if (!sourceBillingIds.length) return []
    const rows = await byChunks<Record<string, unknown>>(sourceBillingIds, (c, from, to) =>
      supabaseAdmin.from("billing_lines").select(LINE_COLUMNS).eq("tenant_id", tenantId).in("source_billing_id", c).order("id").range(from, to))
    return rows.map(toLine)
  },

  /** Lines (any invoice) deducting / charging these subsidy decisions. */
  async linesBySubsidy(tenantId: string, kidSubsidyIds: string[]): Promise<InvoiceLine[]> {
    if (!kidSubsidyIds.length) return []
    const rows = await byChunks<Record<string, unknown>>(kidSubsidyIds, (c, from, to) =>
      supabaseAdmin.from("billing_lines").select(LINE_COLUMNS).eq("tenant_id", tenantId).in("kid_subsidy_id", c).order("id").range(from, to))
    return rows.map(toLine)
  },

  async deleteLines(tenantId: string, ids: string[]): Promise<void> {
    for (const c of chunks(ids)) {
      const { error } = await supabaseAdmin.from("billing_lines").delete().eq("tenant_id", tenantId).in("id", c)
      if (error) throw new Error(error.message)
    }
  },

  // ── Payments ────────────────────────────────────────────────────────────────────────────────
  async payments(tenantId: string, f: { billingIds?: string[]; familyId?: string; unmatched?: boolean; from?: string; to?: string; limit?: number } = {}): Promise<Payment[]> {
    const base = () => {
      let q = supabaseAdmin.from("payments").select(PAYMENT_COLUMNS).eq("tenant_id", tenantId)
      if (f.familyId) q = q.eq("family_id", f.familyId)
      if (f.unmatched) q = q.is("billing_id", null).is("family_id", null)
      if (f.from) q = q.gte("paid_at", f.from)
      if (f.to) q = q.lte("paid_at", f.to)
      return q.order("paid_at", { ascending: false }).order("id")
    }
    if (f.billingIds) {
      if (!f.billingIds.length) return []
      return byChunks<Payment>(f.billingIds, (c, from, to) => base().in("billing_id", c).range(from, to))
    }
    return allPages<Payment>((from, to) => base().range(from, to), f.limit ?? 5000)
  },

  async payment(tenantId: string, id: string): Promise<Payment | null> {
    const { data, error } = await supabaseAdmin.from("payments").select(PAYMENT_COLUMNS).eq("tenant_id", tenantId).eq("id", id).maybeSingle()
    if (error) throw new Error(error.message)
    return (data as Payment | null) ?? null
  },

  async existingImportKeys(tenantId: string, keys: string[]): Promise<Set<string>> {
    if (!keys.length) return new Set()
    const out = new Set<string>()
    for (let i = 0; i < keys.length; i += 200) {
      const { data, error } = await supabaseAdmin.from("payments").select("import_key").eq("tenant_id", tenantId).in("import_key", keys.slice(i, i + 200))
      if (error) throw new Error(error.message)
      for (const r of data ?? []) out.add(r.import_key as string)
    }
    return out
  },

  /** Inserts unless the import key exists (null = duplicate). */
  async insertPayment(row: Omit<Payment, "id" | "created_at">): Promise<Payment | null> {
    const { data, error } = await supabaseAdmin.from("payments").insert([row]).select(PAYMENT_COLUMNS)
    if (error) {
      if (error.code === "23505") return null
      throw new Error(error.message)
    }
    return (data?.[0] as Payment | undefined) ?? null
  },

  async updatePayment(tenantId: string, id: string, patch: Partial<Payment>): Promise<Payment> {
    const { data, error } = await supabaseAdmin.from("payments").update(patch).eq("tenant_id", tenantId).eq("id", id).select(PAYMENT_COLUMNS).single()
    if (error) throw new Error(error.message)
    return data as Payment
  },

  async deletePayment(tenantId: string, id: string): Promise<void> {
    const { error } = await supabaseAdmin.from("payments").delete().eq("tenant_id", tenantId).eq("id", id)
    if (error) throw new Error(error.message)
  },

  async invoicesByReference(tenantId: string, references: string[]): Promise<Map<string, Invoice>> {
    const out = new Map<string, Invoice>()
    for (let i = 0; i < references.length; i += 200) {
      const { data, error } = await supabaseAdmin.from("billing").select(INVOICE_COLUMNS).eq("tenant_id", tenantId).in("qr_reference", references.slice(i, i + 200))
      if (error) throw new Error(error.message)
      for (const r of data ?? []) out.set(r.qr_reference as string, toInvoice(r))
    }
    return out
  },

  /** Balance inputs: open invoices' totals and payments per family. */
  async balanceRows(tenantId: string, familyIds?: string[]): Promise<{ invoices: { family_id: string; total_minor: number }[]; payments: { family_id: string; amount_minor: number }[] }> {
    const iq = () => supabaseAdmin.from("billing").select("id, family_id, total_minor").eq("tenant_id", tenantId).not("family_id", "is", null).not("status", "in", "(draft,void)").order("id")
    const pq = () => supabaseAdmin.from("payments").select("id, family_id, amount_minor").eq("tenant_id", tenantId).not("family_id", "is", null).order("id")
    if (familyIds && !familyIds.length) return { invoices: [], payments: [] }
    const [invoices, payments] = await Promise.all([
      familyIds
        ? byChunks<{ family_id: string; total_minor: number }>(familyIds, (c, from, to) => iq().in("family_id", c).range(from, to))
        : allPages<{ family_id: string; total_minor: number }>((from, to) => iq().range(from, to)),
      familyIds
        ? byChunks<{ family_id: string; amount_minor: number }>(familyIds, (c, from, to) => pq().in("family_id", c).range(from, to))
        : allPages<{ family_id: string; amount_minor: number }>((from, to) => pq().range(from, to)),
    ])
    return { invoices, payments }
  },

  // ── Tariffs ─────────────────────────────────────────────────────────────────────────────────
  async tariffs(tenantId: string): Promise<Tariff[]> {
    const { data, error } = await supabaseAdmin.from("tariffs").select(TARIFF_COLUMNS).eq("tenant_id", tenantId).order("name").order("valid_from", { ascending: false })
    if (error) throw new Error(error.message)
    return (data ?? []) as Tariff[]
  },
  async tariff(tenantId: string, id: string): Promise<Tariff | null> {
    const { data, error } = await supabaseAdmin.from("tariffs").select(TARIFF_COLUMNS).eq("tenant_id", tenantId).eq("id", id).maybeSingle()
    if (error) throw new Error(error.message)
    return (data as Tariff | null) ?? null
  },
  async insertTariff(row: Omit<Tariff, "id" | "created_at" | "updated_at">): Promise<Tariff> {
    const { data, error } = await supabaseAdmin.from("tariffs").insert([row]).select(TARIFF_COLUMNS).single()
    if (error) throw new Error(error.message)
    return data as Tariff
  },
  async updateTariff(tenantId: string, id: string, patch: Partial<Tariff>): Promise<Tariff> {
    const { data, error } = await supabaseAdmin.from("tariffs").update({ ...patch, updated_at: new Date().toISOString() }).eq("tenant_id", tenantId).eq("id", id).select(TARIFF_COLUMNS).single()
    if (error) throw new Error(error.message)
    return data as Tariff
  },
  async deleteTariff(tenantId: string, id: string): Promise<void> {
    const { error } = await supabaseAdmin.from("tariffs").delete().eq("tenant_id", tenantId).eq("id", id)
    if (error) throw new Error(error.message)
  },

  // ── Lookups ─────────────────────────────────────────────────────────────────────────────────
  async currencies(tenantId: string): Promise<{ id: string; currency: string }[]> {
    const { data, error } = await supabaseAdmin.from("currency").select("id, currency").eq("tenant_id", tenantId)
    if (error) throw new Error(error.message)
    return (data ?? []).map((c) => ({ id: c.id as string, currency: String(c.currency).toUpperCase() }))
  },

  async families(tenantId: string, ids?: string[]): Promise<{ id: string; name: string; plan: string | null; status: string | null }[]> {
    type Row = { id: string; name: string; plan: string | null; status: string | null }
    const q = () => supabaseAdmin.from("families").select("id, name, plan, status").eq("tenant_id", tenantId)
    const rows = ids
      ? await byChunks<Row>(ids, (c, from, to) => q().in("id", c).order("id").range(from, to))
      : await allPages<Row>((from, to) => q().order("id").range(from, to))
    return rows.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Active parents with their email and one-line address (debtor / reminder recipients). */
  async parents(tenantId: string, familyIds: string[]): Promise<{ family_id: string; firstname: string; lastname: string; email: string | null; address: string | null; created_at: string; preferred_language?: string | null }[]> {
    if (!familyIds.length) return []
    const data = await byChunks<{ family_id: string; firstname: string; lastname: string; email: string | null; address: string | null; is_active: boolean | null; created_at: string; preferred_language: string | null }>(familyIds, (c, from, to) =>
      supabaseAdmin.from("parents").select("id, family_id, firstname, lastname, email, address, is_active, created_at, preferred_language")
        .eq("tenant_id", tenantId).in("family_id", c).order("id").range(from, to))
    return data
      .filter((p) => p.is_active !== false)
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
  },

  async legalInfo(tenantId: string): Promise<{ legal_entity_name: string | null; street: string | null; postal_code: string | null; city: string | null; country: string | null } | null> {
    const { data, error } = await supabaseAdmin.from("tenant_legal_info").select("legal_entity_name, street, postal_code, city, country").eq("tenant_id", tenantId).maybeSingle()
    if (error) throw new Error(error.message)
    return data
  },

  async tenantName(tenantId: string): Promise<string | null> {
    const { data, error } = await supabaseAdmin.from("tenants").select("name").eq("id", tenantId).maybeSingle()
    if (error) throw new Error(error.message)
    return (data?.name as string | undefined) ?? null
  },

  async tenantIds(): Promise<string[]> {
    const { data, error } = await supabaseAdmin.from("tenants").select("id")
    if (error) throw new Error(error.message)
    return (data ?? []).map((t) => t.id as string)
  },

  /** Roles that manage billing (edit / full): the reminders digest goes to them. */
  async billingRoles(tenantId: string): Promise<string[]> {
    const { data, error } = await supabaseAdmin.from("role_permissions").select("role_id").eq("tenant_id", tenantId).eq("resource", "billing").in("level", ["edit", "full"])
    if (error) throw new Error(error.message)
    return [...new Set((data ?? []).map((r) => r.role_id as string))]
  },

  // ── Monthly run inputs ──────────────────────────────────────────────────────────────────────
  /** Active / ended bookings overlapping [from, to] (planned = offers, not billed), with kid + family. */
  async runBookings(tenantId: string, from: string, to: string): Promise<(RunBooking & { family_id: string | null; kid: RunKid })[]> {
    const data = await allPages<unknown>((a, b) => supabaseAdmin
      .from("kid_bookings")
      .select("id, kid_id, class_id, valid_from, valid_until, days, care_percentage, kids!inner ( id, firstname, lastname, date_of_birth, family_id )")
      .eq("tenant_id", tenantId).in("status", ["active", "ended"])
      .lte("valid_from", to).or(`valid_until.is.null,valid_until.gte.${from}`)
      .order("id").range(a, b))
    return (data as unknown as (RunBooking & { kids: { id: string; firstname: string; lastname: string; date_of_birth: string | null; family_id: string | null } | { id: string; firstname: string; lastname: string; date_of_birth: string | null; family_id: string | null }[] })[]).map((b) => {
      const k = Array.isArray(b.kids) ? b.kids[0] : b.kids
      return {
        id: b.id, kid_id: b.kid_id, class_id: b.class_id, valid_from: b.valid_from, valid_until: b.valid_until, days: b.days,
        care_percentage: Number(b.care_percentage), family_id: k?.family_id ?? null,
        kid: { id: k.id, name: `${k.firstname ?? ""} ${k.lastname ?? ""}`.trim(), date_of_birth: k.date_of_birth },
      }
    })
  },

  async runClasses(tenantId: string, ids: string[]): Promise<Map<string, RunClass>> {
    if (!ids.length) return new Map()
    const data = await byChunks<RunClass>(ids, (c, from, to) => supabaseAdmin.from("classes").select("id, location_id, schedule").eq("tenant_id", tenantId).in("id", c).order("id").range(from, to))
    return new Map(data.map((c) => [c.id, c]))
  },

  /** Signed contracts with a fee, by booking. */
  async runContracts(tenantId: string, bookingIds: string[]): Promise<Map<string, RunContract>> {
    if (!bookingIds.length) return new Map()
    const data = await byChunks<{ booking_id: string; monthly_fee_minor: number; currency_id: string | null }>(bookingIds, (c, from, to) => supabaseAdmin
      .from("contracts").select("id, booking_id, monthly_fee_minor, currency_id, status")
      .eq("tenant_id", tenantId).in("status", ["signed", "Signed"]).in("booking_id", c).not("monthly_fee_minor", "is", null)
      .order("id").range(from, to))
    return new Map(data.map((c) => [c.booking_id as string, { booking_id: c.booking_id as string, monthly_fee_minor: Number(c.monthly_fee_minor), currency_id: (c.currency_id as string | null) ?? null }]))
  },

  /** Dates each child was marked absent in [from, to]. */
  async absences(tenantId: string, kidIds: string[], from: string, to: string): Promise<Map<string, Set<string>>> {
    const out = new Map<string, Set<string>>()
    if (!kidIds.length) return out
    const data = await byChunks<{ kid_id: string; date: string }>(kidIds, (c, a, b) => supabaseAdmin
      .from("kid_attendance").select("id, kid_id, date, status")
      .eq("tenant_id", tenantId).in("kid_id", c).eq("status", "absent").gte("date", from).lte("date", to)
      .order("id").range(a, b))
    for (const r of data) {
      const set = out.get(r.kid_id as string) ?? new Set<string>()
      set.add(String(r.date).slice(0, 10))
      out.set(r.kid_id as string, set)
    }
    return out
  },

  // ── PDF documents (documents, entity_type 'invoice', no subject) ───────────────────────────
  async storePdf(tenantId: string, billingId: string, path: string, pdf: Buffer): Promise<string> {
    const up = await supabaseAdmin.storage.from(BUCKET).upload(path, pdf, { contentType: "application/pdf", upsert: false })
    if (up.error) throw new Error(up.error.message)
    const { data, error } = await supabaseAdmin
      .from("documents")
      .insert([{ tenant_id: tenantId, file_url: path, entity_type: "invoice", entity_id: billingId,
        kid_id: null, user_id: null, family_id: null, parent_id: null, class_id: null, category: null }])
      .select("id").single()
    if (error) {
      await supabaseAdmin.storage.from(BUCKET).remove([path])
      throw new Error(error.message)
    }
    return data.id as string
  },

  async documentPath(tenantId: string, documentId: string): Promise<string | null> {
    const { data, error } = await supabaseAdmin.from("documents").select("file_url").eq("tenant_id", tenantId).eq("id", documentId).maybeSingle()
    if (error) throw new Error(error.message)
    return (data?.file_url as string | undefined) ?? null
  },

  async signedUrl(path: string): Promise<string | null> {
    const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(path, 60 * 10)
    if (error) return null
    return data.signedUrl
  },
}
