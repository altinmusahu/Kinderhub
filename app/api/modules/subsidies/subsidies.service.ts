import { localToday } from "@/lib/zurich-time"
import { placeConfirmation } from "@/lib/billing/place-confirmation"
import { careMismatches, mismatchWarning, type RunSubsidy } from "@/lib/billing/subsidy"
import { BillingRepository } from "../billing/billing.repository"
import { BillingConflictError, BillingInvalidError, BillingNotFoundError, billingContext, type Viewer } from "../billing/billing.service"
import { SubsidiesRepository } from "./subsidies.repository"
import type { KidSubsidiesOverview, KidSubsidy, KidSubsidyView, SubsidyFile, SubsidyProgram } from "./subsidies.types"
import { kidSubsidySchema, programSchema } from "./subsidies.validation"

const MAX_FILE_BYTES = 20 * 1024 * 1024
const FILE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"])
const fileName = (path: string) => path.split("/").pop()!.replace(/^\d+_/, "")

const toRun = (s: KidSubsidy, programName: string): RunSubsidy => ({
  id: s.id, kid_id: s.kid_id, program_id: s.program_id, program_name: programName, booking_id: s.booking_id, valid_from: s.valid_from,
  valid_until: s.valid_until, amount_type: s.amount_type, amount_minor: s.amount_minor, currency_id: s.currency_id, percent: s.percent,
  reference_number: s.reference_number, confirmed_care_percentage: s.confirmed_care_percentage, status: s.status,
})

async function kidOr404(tenantId: string, kidId: string) {
  const kid = await SubsidiesRepository.kid(tenantId, kidId)
  if (!kid) throw new BillingNotFoundError("Child not found")
  return { ...kid, name: `${kid.firstname ?? ""} ${kid.lastname ?? ""}`.trim() }
}

async function subsidyOr404(tenantId: string, id: string): Promise<KidSubsidy> {
  const s = await SubsidiesRepository.subsidy(tenantId, id)
  if (!s) throw new BillingNotFoundError("Subsidy not found")
  return s
}

/** Views (programme name, currency, care-% warnings, letters) for a set of decisions. */
async function views(tenantId: string, subsidies: KidSubsidy[], withFiles: boolean): Promise<KidSubsidyView[]> {
  const kidIds = [...new Set(subsidies.map((s) => s.kid_id))]
  const [programs, names, bookings, currencies, files] = await Promise.all([
    SubsidiesRepository.programs(tenantId, [...new Set(subsidies.map((s) => s.program_id))]),
    SubsidiesRepository.kidNames(tenantId, kidIds),
    SubsidiesRepository.bookings(tenantId, kidIds),
    BillingRepository.currencies(tenantId),
    withFiles ? SubsidiesRepository.files.list(tenantId, subsidies.map((s) => s.id)) : Promise.resolve([]),
  ])
  const urls = await SubsidiesRepository.files.signedUrls(files.map((f) => f.file_url))
  const programName = new Map(programs.map((p) => [p.id, p.name]))
  return subsidies.map((s) => {
    const kidName = names.get(s.kid_id) ?? ""
    const run = toRun(s, programName.get(s.program_id) ?? "Subsidy")
    const own = bookings.filter((b) => b.kid_id === s.kid_id)
    const warnings = s.status === "ended" ? [] : careMismatches(run, own).map((m) => mismatchWarning(kidName, run, m))
    const fs: SubsidyFile[] = files.map((f, i) => ({ f, url: urls[i] })).filter(({ f }) => f.entity_id === s.id)
      .map(({ f, url }) => ({ id: f.id, name: fileName(f.file_url), url, created_at: f.created_at }))
    return { ...s, program_name: run.program_name, kid_name: kidName, currency: currencies.find((c) => c.id === s.currency_id)?.currency ?? null, warnings, files: fs }
  })
}

async function validated(v: Viewer, kidId: string, raw: unknown, excludeId?: string) {
  const input = kidSubsidySchema.parse(raw)
  const [program, ctx, bookings] = await Promise.all([
    SubsidiesRepository.program(v.tenantId, input.program_id),
    billingContext(v.tenantId),
    SubsidiesRepository.bookings(v.tenantId, [kidId]),
  ])
  if (!program) throw new BillingNotFoundError("Programme not found")
  if (input.booking_id && !bookings.some((b) => b.id === input.booking_id)) throw new BillingInvalidError("The booking belongs to another child")
  const money = input.amount_type !== "percentage"
  if (money && !ctx.currency) throw new BillingInvalidError("No CHF currency")
  // Two approved decisions of the same programme for the same days would deduct twice.
  if (input.status === "approved") {
    const others = (await SubsidiesRepository.subsidies(v.tenantId, { kidIds: [kidId], status: ["approved"] }))
      .filter((o) => o.id !== excludeId && o.program_id === input.program_id &&
        o.valid_from <= (input.valid_until ?? "9999-12-31") && (o.valid_until ?? "9999-12-31") >= input.valid_from &&
        (!o.booking_id || !input.booking_id || o.booking_id === input.booking_id))
    if (others.length) throw new BillingConflictError("An approved subsidy of this programme already covers these dates")
  }
  return {
    ...input,
    amount_minor: money ? input.amount_minor : null,
    percent: money ? null : input.percent,
    currency_id: money ? ctx.currency!.id : null,
  }
}

export const SubsidiesService = {
  // ── Programmes ──────────────────────────────────────────────────────────────────────────────
  programs: (tenantId: string) => SubsidiesRepository.programs(tenantId),

  async saveProgram(v: Viewer, id: string | null, raw: unknown): Promise<SubsidyProgram> {
    const input = programSchema.parse(raw)
    if (!id) return SubsidiesRepository.insertProgram({ tenant_id: v.tenantId, ...input })
    if (!(await SubsidiesRepository.program(v.tenantId, id))) throw new BillingNotFoundError("Programme not found")
    return SubsidiesRepository.updateProgram(v.tenantId, id, input)
  },

  async deleteProgram(v: Viewer, id: string): Promise<SubsidyProgram> {
    const p = await SubsidiesRepository.program(v.tenantId, id)
    if (!p) throw new BillingNotFoundError("Programme not found")
    if (await SubsidiesRepository.programInvoiceCount(v.tenantId, id)) throw new BillingConflictError("This programme has invoices: it can't be deleted")
    await SubsidiesRepository.deleteProgram(v.tenantId, id)
    return p
  },

  // ── Overview (Billing → Subsidies) ─────────────────────────────────────────────────────────
  async list(tenantId: string, status?: string[]): Promise<KidSubsidyView[]> {
    return views(tenantId, await SubsidiesRepository.subsidies(tenantId, { status }), false)
  },

  // ── One child ──────────────────────────────────────────────────────────────────────────────
  async forKid(tenantId: string, kidId: string, now = new Date()): Promise<KidSubsidiesOverview> {
    const kid = await kidOr404(tenantId, kidId)
    const today = localToday(now)
    const [subsidies, bookings, ctx, programs, plan, tariffs] = await Promise.all([
      SubsidiesRepository.subsidies(tenantId, { kidIds: [kidId] }),
      SubsidiesRepository.bookings(tenantId, [kidId]),
      billingContext(tenantId),
      SubsidiesRepository.programs(tenantId),
      SubsidiesRepository.familyPlan(tenantId, kid.family_id),
      BillingRepository.tariffs(tenantId),
    ])
    const [list, classes, contracts] = await Promise.all([
      views(tenantId, subsidies, true),
      SubsidiesRepository.classes(tenantId, [...new Set(bookings.map((b) => b.class_id))]),
      BillingRepository.runContracts(tenantId, bookings.map((b) => b.id)),
    ])
    const programName = new Map(programs.map((p) => [p.id, p.name]))
    const run = subsidies.map((s) => toRun(s, programName.get(s.program_id) ?? "Subsidy"))
    // Current and coming places (planned and active, not finished).
    const current = bookings.filter((b) => b.status !== "ended" && (b.valid_until === null || b.valid_until >= today))
    const confirmations = ctx.currency
      ? current.map((b) => placeConfirmation({
        kid: { name: kid.name, date_of_birth: kid.date_of_birth }, booking: b, cls: classes.get(b.class_id), contract: contracts.get(b.id),
        tariffs, plan, currency_id: ctx.currency!.id, currency_code: ctx.currency!.code, units: ctx.units, meals: ctx.rules.meals, subsidies: run, today,
      }))
      : []
    return {
      kid_id: kid.id, kid_name: kid.name, subsidies: list, confirmations,
      programs: programs.map((p) => ({ id: p.id, name: p.name })),
      bookings: bookings.map((b) => ({ id: b.id, care_percentage: b.care_percentage, label: `${classes.get(b.class_id)?.name ?? "Booking"} from ${b.valid_from.split("-").reverse().join("/")} (${b.care_percentage} %, ${b.status})` })),
    }
  },

  async create(v: Viewer, kidId: string, raw: unknown): Promise<{ subsidy: KidSubsidy; kidName: string }> {
    const kid = await kidOr404(v.tenantId, kidId)
    const row = await validated(v, kidId, raw)
    return { subsidy: await SubsidiesRepository.insertSubsidy({ tenant_id: v.tenantId, kid_id: kidId, ...row }), kidName: kid.name }
  },

  async update(v: Viewer, id: string, raw: unknown): Promise<{ subsidy: KidSubsidy; kidName: string }> {
    const s = await subsidyOr404(v.tenantId, id)
    const kid = await kidOr404(v.tenantId, s.kid_id)
    const row = await validated(v, s.kid_id, raw, id)
    return { subsidy: await SubsidiesRepository.updateSubsidy(v.tenantId, id, row), kidName: kid.name }
  },

  /** Only decisions never billed; a billed one is set to 'ended' instead (keeps the invoices' trail). */
  async delete(v: Viewer, id: string): Promise<{ subsidy: KidSubsidy; kidName: string }> {
    const s = await subsidyOr404(v.tenantId, id)
    const kid = await kidOr404(v.tenantId, s.kid_id)
    if ((await BillingRepository.linesBySubsidy(v.tenantId, [id])).length) {
      throw new BillingConflictError("This subsidy is on invoices: set it to Ended (with an end date) instead of deleting it")
    }
    const files = await SubsidiesRepository.files.list(v.tenantId, [id])
    await SubsidiesRepository.files.remove(v.tenantId, files.map((f) => f.id), files.map((f) => f.file_url))
    await SubsidiesRepository.deleteSubsidy(v.tenantId, id)
    return { subsidy: s, kidName: kid.name }
  },

  async addFile(v: Viewer, id: string, file: File): Promise<{ file: SubsidyFile; subsidy: KidSubsidy; kidName: string }> {
    const s = await subsidyOr404(v.tenantId, id)
    const kid = await kidOr404(v.tenantId, s.kid_id)
    if (file.size === 0 || file.size > MAX_FILE_BYTES) throw new BillingInvalidError("Files must be 20 MB or smaller")
    if (!FILE_TYPES.has(file.type)) throw new BillingInvalidError("Attach a PDF or a photo (JPG, PNG, WebP, HEIC)")
    const path = `kid-subsidies/${v.tenantId}/${id}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`
    await SubsidiesRepository.files.upload(path, file)
    let doc
    try {
      doc = await SubsidiesRepository.files.insert(v.tenantId, id, path)
    } catch (e) {
      await SubsidiesRepository.files.removeFile(path)
      throw e
    }
    const [url] = await SubsidiesRepository.files.signedUrls([path])
    return { file: { id: doc.id, name: fileName(path), url: url ?? null, created_at: doc.created_at }, subsidy: s, kidName: kid.name }
  },

  async removeFile(v: Viewer, id: string, documentId: string): Promise<{ subsidy: KidSubsidy; kidName: string }> {
    const s = await subsidyOr404(v.tenantId, id)
    const kid = await kidOr404(v.tenantId, s.kid_id)
    const f = (await SubsidiesRepository.files.list(v.tenantId, [id])).find((x) => x.id === documentId)
    if (!f) throw new BillingNotFoundError("File not found")
    await SubsidiesRepository.files.remove(v.tenantId, [f.id], [f.file_url])
    return { subsidy: s, kidName: kid.name }
  },
}
