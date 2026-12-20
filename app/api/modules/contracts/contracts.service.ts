import { ConsentService } from "../kid_consents/kid_consents.service"
import { ContractsRepository } from "./contracts.repository"
import { ContractTemplatesRepository } from "../contract_templates/contract_templates.repository"
import { KidBookingsService } from "../kid_bookings/kid_bookings.service"
import { KidBookingsRepository } from "../kid_bookings/kid_bookings.repository"
import { WaitlistService } from "../waitlist/waitlist.service"
import { ParentActionTokensService } from "../parent_action_tokens/parent_action_tokens.service"
import { NotificationsService } from "../notifications/notifications.service"
import { sendEmail } from "@/lib/email"
import { checkWeekdayCapacity, describeConflicts, describeDays, WEEKDAYS, type BookingDays } from "@/lib/bookings"
import { formatDateL, formatListL, formatMoneyL, formatPercentL, resolveLanguage, weekdayNameL, type AppLanguage } from "@/lib/locale"
import { translator } from "@/lib/app-messages"
import { formatDate } from "@/components/ui/helper"
import {
  SIGNABLE_STATUSES,
  type Contract, type ContractParentView, type ContractSigner, type ContractView, type ContractWithRelations, type SendResult,
} from "./contracts.types"
import {
  enrollmentContractSchema, signContractSchema,
  type CreateContractInput, type UpdateContractInput,
} from "./contracts.validation"

export class ContractNotFoundError extends Error {}
export class ContractConflictError extends Error {}
export class ContractInvalidError extends Error {}

/** Contract signing links stay valid for 14 days. */
export const CONTRACT_SIGN_TTL_HOURS = 14 * 24

export function resolveTemplate(body: string, vars: Record<string, string>): string {
  return body.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? `{{${key}}}`)
}

export function buildContractNumber(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, "0")
  const d = String(now.getDate()).padStart(2, "0")
  const rand = Math.floor(Math.random() * 9000) + 1000
  return `KH-${y}${m}${d}-${rand}`
}

/** "CHF 1’850.00" — minor units (Rappen) → display. */
export function formatMoney(minor: number | null | undefined, currency: string | null | undefined): string | null {
  if (minor === null || minor === undefined) return null
  const amount = (minor / 100).toLocaleString("de-CH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return `${currency || "CHF"} ${amount}`
}

/**
 * Template variables. Existing: {{family_name}}, {{kid_name}}, {{valid_from}}, {{valid_until}}.
 * Added for weekday places: {{days}}, {{care_percentage}}, {{monthly_fee}}, {{guardian_names}},
 * plus {{class_name}}. Dates DD/MM/YYYY.
 */
export function buildContractVars(a: {
  family_name: string | null
  kid_name: string
  class_name?: string | null
  valid_from: string
  valid_until: string | null
  days?: BookingDays | null
  care_percentage?: number | null
  monthly_fee?: string | null
  guardian_names: string[]
  /** The template's language: dates, weekdays and "open-ended" in that language (Swiss formatting). */
  language?: AppLanguage
}): Record<string, string> {
  if (a.language) {
    const lang = a.language
    const t = translator(lang)
    return {
      family_name: a.family_name ?? "",
      kid_name: a.kid_name,
      class_name: a.class_name ?? "",
      valid_from: formatDateL(lang, a.valid_from),
      valid_until: a.valid_until ? formatDateL(lang, a.valid_until) : t("contract.openEnded"),
      days: a.days ? describeDaysL(lang, a.days) : "",
      care_percentage: a.care_percentage !== null && a.care_percentage !== undefined ? formatPercentL(lang, a.care_percentage) : "",
      monthly_fee: a.monthly_fee ?? "",
      guardian_names: formatListL(lang, a.guardian_names),
    }
  }
  return {
    family_name: a.family_name ?? "",
    kid_name: a.kid_name,
    class_name: a.class_name ?? "",
    valid_from: formatDate(a.valid_from),
    valid_until: a.valid_until ? formatDate(a.valid_until) : "open-ended",
    days: a.days ? describeDays(a.days, "long") : "",
    care_percentage: a.care_percentage !== null && a.care_percentage !== undefined ? `${a.care_percentage}%` : "",
    monthly_fee: a.monthly_fee ?? "",
    guardian_names: a.guardian_names.join(", "),
  }
}

/** "Montag ganzer Tag, Mittwoch Vormittag" in the given language. */
export function describeDaysL(lang: AppLanguage, days: BookingDays): string {
  const t = translator(lang)
  const parts = WEEKDAYS.flatMap((d) => {
    const v = days[d as keyof BookingDays]
    if (!v) return []
    const what = v === "full" ? t("contract.fullDay") : v === "half_am" ? t("contract.morning") : t("contract.afternoon")
    return [`${weekdayNameL(lang, d)} ${what}`]
  })
  return parts.length ? parts.join(", ") : t("contract.noDays")
}

/** Every required guardian has signed. */
export function allSigned(signers: { parent_id: string }[], signedParentIds: Iterable<string>): boolean {
  const signed = new Set(signedParentIds)
  return signers.length > 0 && signers.every((s) => signed.has(s.parent_id))
}

async function feeLabel(tenantId: string, c: Pick<Contract, "monthly_fee_minor" | "currency_id">, lang?: AppLanguage): Promise<string | null> {
  if (c.monthly_fee_minor === null) return null
  const cur = c.currency_id ? await ContractsRepository.currency(tenantId, c.currency_id) : null
  return lang ? formatMoneyL(lang, c.monthly_fee_minor, cur?.currency ?? "CHF") : formatMoney(c.monthly_fee_minor, cur?.currency ?? "CHF")
}

async function signersOf(tenantId: string, c: ContractWithRelations): Promise<ContractSigner[]> {
  const [guardians, sigs] = await Promise.all([
    ContractsRepository.guardians(tenantId, c.family_id),
    ContractsRepository.signatures(tenantId, [c.id]),
  ])
  const byParent = new Map(sigs.map((s) => [s.parent_id, s]))
  const rows: ContractSigner[] = guardians.map((g) => ({
    parent_id: g.id, name: `${g.firstname} ${g.lastname}`.trim(), email: g.email,
    signed_at: byParent.get(g.id)?.signed_at ?? null, signed_name: byParent.get(g.id)?.signed_name ?? null,
  }))
  // Someone who signed and is no longer listed as a guardian still shows.
  for (const s of sigs) {
    if (!rows.some((r) => r.parent_id === s.parent_id)) {
      rows.push({ parent_id: s.parent_id, name: s.signed_name, email: null, signed_at: s.signed_at, signed_name: s.signed_name })
    }
  }
  return rows
}

async function view(tenantId: string, c: ContractWithRelations): Promise<ContractView> {
  const [signers, fee] = await Promise.all([signersOf(tenantId, c), feeLabel(tenantId, c)])
  return { ...c, signers, monthly_fee_label: fee }
}

type Viewer = { tenantId: string; userId: string }

export const ContractsService = {
  async getAll(tenantId: string): Promise<ContractWithRelations[]> {
    return ContractsRepository.findAll(tenantId)
  },

  async getByFamilyId(tenantId: string, familyId: string): Promise<ContractWithRelations[]> {
    return ContractsRepository.findByFamilyId(tenantId, familyId)
  },

  async getById(id: string, tenantId: string): Promise<ContractWithRelations> {
    const contract = await ContractsRepository.findById(id, tenantId)
    if (!contract) throw new Error("Contract not found")
    return contract
  },

  /** Contracts of a child, with who signed (enrollment page). */
  async listForKid(tenantId: string, kidId: string): Promise<ContractView[]> {
    const rows = await ContractsRepository.findByKidId(tenantId, kidId)
    return Promise.all(rows.map((c) => view(tenantId, c)))
  },

  async getView(tenantId: string, id: string): Promise<ContractView> {
    const c = await ContractsRepository.findById(id, tenantId)
    if (!c) throw new ContractNotFoundError("Contract not found")
    return view(tenantId, c)
  },

  /** Generic contract (POST /api/contracts). Caller vars fill any extra placeholders. */
  async create(tenantId: string, input: CreateContractInput, vars: Record<string, string>): Promise<ContractWithRelations> {
    const template = await ContractTemplatesRepository.findById(input.template_id, tenantId)
    if (!template) throw new Error("Contract template not found")
    return ContractsService.render(tenantId, {
      templateBody: template.body, templateId: template.id, language: template.language, familyId: input.family_id, kidId: input.kid_id,
      validFrom: input.valid_from, validUntil: input.valid_until, bookingId: input.booking_id,
      monthlyFeeMinor: input.monthly_fee_minor, currencyId: input.currency_id, extraVars: vars,
    })
  },

  /** Renders the template with the standard variables, stores the text, creates a draft. */
  async render(tenantId: string, a: {
    templateBody: string; templateId: string; familyId: string; kidId: string; validFrom: string; validUntil: string | null
    bookingId: string | null; monthlyFeeMinor: number | null; currencyId: string | null; extraVars?: Record<string, string>
    kidName?: string; familyName?: string | null; className?: string | null; days?: BookingDays | null; carePercentage?: number | null
    /** The template's language (contract_templates.language). */
    language?: string | null
  }): Promise<ContractWithRelations> {
    const language = resolveLanguage(a.language)
    const guardians = await ContractsRepository.guardians(tenantId, a.familyId)
    const fee = await feeLabel(tenantId, { monthly_fee_minor: a.monthlyFeeMinor, currency_id: a.currencyId }, language)
    const vars = {
      ...(a.extraVars ?? {}),
      ...buildContractVars({
        family_name: a.familyName ?? a.extraVars?.family_name ?? null,
        kid_name: a.kidName ?? a.extraVars?.kid_name ?? "",
        class_name: a.className ?? null,
        valid_from: a.validFrom, valid_until: a.validUntil, days: a.days ?? null,
        care_percentage: a.carePercentage ?? null, monthly_fee: fee,
        guardian_names: guardians.map((g) => `${g.firstname} ${g.lastname}`.trim()),
        language,
      }),
    }
    const contractNumber = buildContractNumber()
    const storagePath = `${tenantId}/${contractNumber}.txt`
    await ContractsRepository.uploadPdf(storagePath, new Blob([resolveTemplate(a.templateBody, vars)], { type: "text/plain" }), "text/plain")
    const created = await ContractsRepository.create({
      tenant_id: tenantId, family_id: a.familyId, kid_id: a.kidId, template_id: a.templateId,
      contract_number: contractNumber, generated_pdf: storagePath, status: "draft",
      valid_from: a.validFrom, valid_until: a.validUntil, booking_id: a.bookingId,
      monthly_fee_minor: a.monthlyFeeMinor, currency_id: a.currencyId,
    })
    const full = await ContractsRepository.findById(created.id, tenantId)
    if (!full) throw new Error("Failed to fetch created contract")
    return full
  },

  /**
   * Contract for an enquiry: books the days as a planned booking (age range checked, override
   * as for enrollment), renders the template, creates a draft. Moves the enquiry to 'offered'.
   */
  async createForEnquiry(v: Viewer, enquiryId: string, raw: unknown, canOverrideAge: boolean): Promise<{ contract: ContractView; bookingId: string }> {
    const input = enrollmentContractSchema.parse(raw)
    const entry = await WaitlistService.get(v.tenantId, enquiryId)
    if (!entry.family_id) throw new ContractInvalidError("This child has no family")
    const template = await ContractTemplatesRepository.findById(input.template_id, v.tenantId)
    if (!template) throw new ContractInvalidError("Contract template not found")

    const saved = await KidBookingsService.save({
      tenantId: v.tenantId, userId: v.userId, kidId: entry.kid_id, canOverrideAge,
      input: {
        class_id: input.class_id, valid_from: input.valid_from, valid_until: input.valid_until, days: input.days,
        status: "planned", override_age_range: input.override_age_range, override_reason: input.override_reason,
      },
    })
    const contract = await ContractsService.render(v.tenantId, {
      templateBody: template.body, templateId: template.id, language: template.language, familyId: entry.family_id, kidId: entry.kid_id,
      validFrom: input.valid_from, validUntil: input.valid_until, bookingId: saved.booking.id,
      monthlyFeeMinor: input.monthly_fee_minor, currencyId: input.currency_id,
      kidName: `${entry.firstname ?? ""} ${entry.lastname ?? ""}`.trim(), familyName: entry.family_name,
      className: saved.cls.name, days: saved.booking.days, carePercentage: saved.booking.care_percentage,
    })
    await WaitlistService.advanceForKid(v.tenantId, entry.kid_id, "offered")
    return { contract: await view(v.tenantId, contract), bookingId: saved.booking.id }
  },

  /**
   * Sends (or re-sends) signing links to every guardian who hasn't signed yet. Draft → sent;
   * the child's enquiry moves to 'contract_sent'. Warns (does not block) when the booked days
   * are full today: the places are only taken when everyone has signed.
   */
  async send(v: Viewer, id: string, origin: string): Promise<{ contract: ContractView; result: SendResult }> {
    const c = await ContractsRepository.findById(id, v.tenantId)
    if (!c) throw new ContractNotFoundError("Contract not found")
    if (!["draft", ...SIGNABLE_STATUSES].includes(c.status)) throw new ContractConflictError(`A ${c.status} contract can't be sent.`)
    const signers = (await signersOf(v.tenantId, c)).filter((s) => !s.signed_at)
    if (signers.length === 0) throw new ContractInvalidError("This family has no guardian left to sign. Add a guardian first.")

    let capacityWarning: string | null = null
    if (c.booking_id) {
      const b = await KidBookingsRepository.findById(v.tenantId, c.booking_id)
      const cls = b ? await KidBookingsRepository.findClass(v.tenantId, b.class_id) : null
      if (b && cls) {
        const check = checkWeekdayCapacity({
          capacity: cls.capacity, existing: await KidBookingsRepository.activeForClass(v.tenantId, cls.id),
          booking: { kid_id: b.kid_id, valid_from: b.valid_from, valid_until: b.valid_until, days: b.days },
        })
        if (!check.ok) capacityWarning = `${cls.name} is currently full on ${describeConflicts(check.conflicts)}. The booking can only start once a place is free.`
      }
    }

    const kita = await ContractsRepository.tenantName(v.tenantId)
    const links: SendResult["links"] = []
    for (const s of signers) {
      const issued = await ParentActionTokensService.issue({
        tenantId: v.tenantId, parentId: s.parent_id, purpose: "contract_sign",
        entityType: "contract", entityId: c.id, ttlHours: CONTRACT_SIGN_TTL_HOURS,
      })
      const url = `${origin}${issued.path}`
      let emailed = false
      if (s.email) {
        const res = await sendEmail({
          tenantId: v.tenantId, to: s.email,
          subject: `Childcare contract for ${c.kid_firstname ?? "your child"}`,
          text: `Hello ${s.name},\n\n${kita ?? "Your Kita"} has sent you the childcare contract for ${c.kid_firstname ?? "your child"}. Please read and sign it here (valid until ${formatDate(issued.expiresAt)}):\n\n${url}\n`,
        })
        emailed = res.sent
      }
      links.push({ parent_id: s.parent_id, name: s.name, url, expires_at: issued.expiresAt, emailed })
    }
    if (c.status === "draft") {
      const ok = await ContractsRepository.updateIfStatus(id, v.tenantId, ["draft"], { status: "sent", sent_at: new Date().toISOString() })
      if (!ok) throw new ContractConflictError("This contract was changed meanwhile. Reload and try again.")
    }
    await WaitlistService.advanceForKid(v.tenantId, c.kid_id, "contract_sent")
    return { contract: await ContractsService.getView(v.tenantId, id), result: { links, capacity_warning: capacityWarning } }
  },

  /** Voids an unsigned contract; its planned booking is removed. */
  async void(v: Viewer, id: string): Promise<ContractView> {
    const c = await ContractsRepository.findById(id, v.tenantId)
    if (!c) throw new ContractNotFoundError("Contract not found")
    const ok = await ContractsRepository.updateIfStatus(id, v.tenantId, ["draft", "sent", "partially_signed"], { status: "void" })
    if (!ok) throw new ContractConflictError(c.status === "signed" ? "A signed contract can't be voided. End the booking instead." : "This contract is already void.")
    if (c.booking_id) await KidBookingsRepository.deletePlanned(v.tenantId, c.booking_id)
    return ContractsService.getView(v.tenantId, id)
  },

  async updateStatus(id: string, tenantId: string, input: UpdateContractInput): Promise<Contract> {
    await ContractsService.getById(id, tenantId)
    if (input.status === "void") {
      const ok = await ContractsRepository.updateIfStatus(id, tenantId, ["draft", "sent", "partially_signed"], { status: "void" })
      if (!ok) throw new ContractConflictError("Only an unsigned contract can be voided.")
    }
    return ContractsService.getById(id, tenantId)
  },

  async getSignedPdfUrl(id: string, tenantId: string): Promise<string> {
    const contract = await ContractsService.getById(id, tenantId)
    return ContractsRepository.getSignedPdfUrl(contract.generated_pdf)
  },

  async delete(id: string, tenantId: string): Promise<void> {
    const contract = await ContractsService.getById(id, tenantId)
    await ContractsRepository.deletePdf(contract.generated_pdf)
    return ContractsRepository.delete(id, tenantId)
  },

  // ── Guardian signing (public, /p/<token>) ───────────────────────────────────────────────────

  /** The contract as the guardian sees it, if the link is valid. Read-only. */
  async parentView(token: string, now = new Date()): Promise<ContractParentView | null> {
    const found = await openSignLink(token, now)
    if (!found) return null
    const { c, parentId, signers } = found
    const [body, fee, kita, booking, purposes] = await Promise.all([
      ContractsRepository.downloadText(c.generated_pdf),
      feeLabel(c.tenant_id, c),
      ContractsRepository.tenantName(c.tenant_id),
      c.booking_id ? KidBookingsRepository.findById(c.tenant_id, c.booking_id) : Promise.resolve(null),
      // Keep existing signing links usable during rollout. No decisions are offered without valid wording.
      ConsentService.purposes(c.tenant_id).catch(() => []),
    ])
    return {
      purposes, kita_name: kita, contract_number: c.contract_number,
      kid_name: `${c.kid_firstname ?? ""} ${c.kid_lastname ?? ""}`.trim(),
      guardian_name: signers.find((s) => s.parent_id === parentId)?.name ?? "",
      body, valid_from: c.valid_from, valid_until: c.valid_until,
      days: booking ? describeDays(booking.days, "long") : null,
      care_percentage: booking?.care_percentage ?? null, monthly_fee_label: fee,
      signers: signers.map((s) => ({ name: s.name, signed: !!s.signed_at })),
    }
  },

  /**
   * A guardian signs (simple electronic signature: typed name + agreement, with time, IP and
   * browser recorded). Uses the link up. When every guardian has signed: contract 'signed',
   * enquiry 'signed', child 'enrolled', booking 'active' (capacity re-checked), signed copy
   * stored in documents.
   */
  async signByToken(input: unknown, ctx: { ip?: string | null; userAgent?: string | null }, now = new Date()):
    Promise<{ status: "signed" | "partially_signed" | "invalid" | "expired" | "used" | "not_open" }> {
    const d = signContractSchema.parse(input)
    const found = await openSignLink(d.token, now)
    if (!found) {
      const check = await ParentActionTokensService.verify(d.token, now)
      return { status: check.status === "valid" ? "not_open" : check.status }
    }
    const { c } = found
    if (d.decisions) {
      const saved = await ConsentService.submit({
        tenantId: c.tenant_id, kidId: c.kid_id, token: d.token, decisions: d.decisions,
        language: d.language, signedName: d.signed_name, context: ctx,
      })
      if (!saved) return { status: "used" }
    } else {
      const consumed = await ParentActionTokensService.consume(d.token, ctx, now)
      if (consumed.status !== "consumed") return { status: consumed.status }
      const inserted = await ContractsRepository.insertSignature({
        tenant_id: c.tenant_id, contract_id: c.id, parent_id: consumed.record.parent_id, signed_name: d.signed_name,
        signed_at: now.toISOString(), ip: ctx.ip?.slice(0, 64) ?? null, user_agent: ctx.userAgent?.slice(0, 400) ?? null,
      })
      if (!inserted) return { status: "used" }
    }

    const signers = await signersOf(c.tenant_id, c)
    const signedIds = signers.filter((s) => s.signed_at).map((s) => s.parent_id)
    if (!allSigned([...found.requiredIds].map((id) => ({ parent_id: id })), signedIds)) {
      await ContractsRepository.updateIfStatus(c.id, c.tenant_id, ["sent"], { status: "partially_signed" })
      return { status: "partially_signed" }
    }
    const moved = await ContractsRepository.updateIfStatus(c.id, c.tenant_id, SIGNABLE_STATUSES, { status: "signed", signed_at: now.toISOString() })
    if (!moved) return { status: "signed" } // another guardian's request finished it
    await finalise(c, signers, now)
    return { status: "signed" }
  },
}

/** A valid contract_sign link whose contract is waiting for this guardian. */
async function openSignLink(token: string, now = new Date()): Promise<{ c: ContractWithRelations; parentId: string; signers: ContractSigner[]; requiredIds: Set<string> } | null> {
  const check = await ParentActionTokensService.verify(token, now)
  if (check.status !== "valid") return null
  const r = check.record
  if (r.purpose !== "contract_sign" || r.entity_type !== "contract") return null
  const c = await ContractsRepository.findById(r.entity_id, r.tenant_id)
  if (!c || !SIGNABLE_STATUSES.includes(c.status)) return null
  const signers = await signersOf(r.tenant_id, c)
  const guardians = await ContractsRepository.guardians(r.tenant_id, c.family_id)
  const requiredIds = new Set(guardians.map((g) => g.id))
  if (!requiredIds.has(r.parent_id)) return null
  if (signers.find((s) => s.parent_id === r.parent_id)?.signed_at) return null
  return { c, parentId: r.parent_id, signers, requiredIds }
}

/** Everything that follows the last signature. Each step is independent; failures notify staff. */
async function finalise(c: ContractWithRelations, signers: ContractSigner[], now: Date): Promise<void> {
  const problems: string[] = []
  const kidName = `${c.kid_firstname ?? ""} ${c.kid_lastname ?? ""}`.trim() || "a child"

  if (c.booking_id) {
    try {
      const b = await KidBookingsRepository.findById(c.tenant_id, c.booking_id)
      if (b && b.status === "planned") {
        await KidBookingsService.save({
          tenantId: c.tenant_id, userId: null, kidId: c.kid_id, bookingId: b.id, canOverrideAge: true, today: now,
          input: { class_id: b.class_id, valid_from: b.valid_from, valid_until: b.valid_until, days: b.days, status: "active" },
        })
      }
    } catch (e) {
      problems.push(`the booking could not be activated (${e instanceof Error ? e.message : "error"})`)
    }
  }
  try {
    await ContractsRepository.setKidEnrolled(c.tenant_id, c.kid_id)
    await ContractsRepository.setFamilyActiveIfProspect(c.tenant_id, c.family_id)
    await WaitlistService.advanceForKid(c.tenant_id, c.kid_id, "signed")
  } catch (e) {
    problems.push(`the child's status could not be updated (${e instanceof Error ? e.message : "error"})`)
  }
  try {
    const body = await ContractsRepository.downloadText(c.generated_pdf)
    const sigs = await ContractsRepository.signatures(c.tenant_id, [c.id])
    const names = new Map(signers.map((s) => [s.parent_id, s.name]))
    const block = sigs.map((s) =>
      `- ${s.signed_name} (guardian: ${names.get(s.parent_id) ?? "—"}), signed ${formatDate(s.signed_at)} ${s.signed_at.slice(11, 16)} UTC, IP ${s.ip ?? "—"}`,
    ).join("\n")
    const text = `${body}\n\n────────────────────────────────────────\nSignatures — contract ${c.contract_number}\n${block}\n\nSigned electronically via Kinderhub: a simple electronic signature (typed name and confirmation through a personal link). This is not a qualified electronic signature under ZertES.\n`
    const docId = await ContractsRepository.storeSignedCopy({
      tenantId: c.tenant_id, kidId: c.kid_id, familyId: c.family_id,
      path: `contracts/${c.tenant_id}/${c.contract_number}-signed.txt`, text,
    })
    await ContractsRepository.update(c.id, c.tenant_id, { signed_document_id: docId })
  } catch (e) {
    problems.push(`the signed copy could not be stored (${e instanceof Error ? e.message : "error"})`)
  }

  const roles = await ContractsRepository.ownerAdminRoleIds(c.tenant_id).catch(() => [] as string[])
  for (const roleId of roles) {
    await NotificationsService.create({
      tenantId: c.tenant_id, recipient: { roleId }, type: "contract_signed",
      title: problems.length ? `Contract signed for ${kidName} — needs attention` : `Contract signed: ${kidName}`,
      body: problems.length ? `All guardians signed, but ${problems.join("; ")}.` : null,
      entityType: "kid", entityId: c.kid_id,
    }).catch(() => {})
  }
}
