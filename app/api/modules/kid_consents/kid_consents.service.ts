import { consentChecks, consentState, currentPurposes, type ConsentMatrix, type Purpose, type PurposeKey } from "@/lib/consent"
import { logActivity } from "@/lib/log-activity"
import { ContractsRepository } from "../contracts/contracts.repository"
import { TenantSettingsRepository } from "../tenant_settings/tenant_settings.repository"
import { hashToken, ParentActionTokensService } from "../parent_action_tokens/parent_action_tokens.service"
import { consumeContextSchema } from "../parent_action_tokens/parent_action_tokens.validation"
import type { ParentActionToken } from "../parent_action_tokens/parent_action_tokens.types"
import { ConsentRepository } from "./kid_consents.repository"
import { ConsentConflict, type KidConsent, type ParentSubmission } from "./kid_consents.types"
import { catalogSchema, staffConsentSchema } from "./kid_consents.validation"

async function catalog(tenantId: string) {
  const setting = await TenantSettingsRepository.findOne(tenantId, "consent.purposes")
  const parsed = catalogSchema.safeParse(setting?.value)
  // Never turn a malformed or absent setting into permission based on old wording.
  if (!setting || !parsed.success) throw new ConsentConflict("Consent settings are unavailable.")
  return { setting, purposes: parsed.data }
}

async function guardians(tenantId: string, familyId: string | null) {
  if (!familyId) return []
  return (await ContractsRepository.guardians(tenantId, familyId))
    .map(g => ({ id: g.id, name: [g.firstname, g.lastname].join(" ").trim() }))
}

async function classData(tenantId: string, classId: string) {
  const [kids, { purposes: revisions }] = await Promise.all([
    ConsentRepository.roster(tenantId, classId), catalog(tenantId),
  ])
  const purposes = currentPurposes(revisions)
  const rows = await ConsentRepository.decisions(tenantId, kids.map(k => k.id))
  const byKid = new Map(rows.map(r => [r.kid_id + "/" + r.purpose_key, r]))
  const matrix: ConsentMatrix = {
    purposes,
    kids: kids.map(k => ({
      id: k.id, name: [k.firstname, k.lastname].join(" ").trim(),
      states: Object.fromEntries(purposes.map(p => [p.key, consentState(p, byKid.get(k.id + "/" + p.key))])) as ConsentMatrix["kids"][number]["states"],
    })),
  }
  return { kids, rows, matrix }
}

export const ConsentService = {
  async purposes(tenantId: string) {
    return currentPurposes((await catalog(tenantId)).purposes)
  },

  async revise(tenantId: string, userId: string, input: Purpose) {
    const { setting, purposes } = await catalog(tenantId)
    const current = currentPurposes(purposes).find(p => p.key === input.key)
    if (current?.version !== input.version) throw new ConsentConflict()
    if (JSON.stringify(current.text) === JSON.stringify(input.text)) throw new ConsentConflict("No wording changed.")
    return ConsentRepository.revise(setting, [...purposes, { ...input, version: current.version + 1 }], userId)
  },

  async profile(tenantId: string, kidId: string, familyId: string | null) {
    const [{ purposes }, history, parents] = await Promise.all([
      catalog(tenantId), ConsentRepository.decisions(tenantId, [kidId], true), guardians(tenantId, familyId),
    ])
    return { catalog: purposes, history, guardians: parents }
  },

  /** For the consent PDF: current wording, each purpose's latest decision, and the family's guardians. */
  async sheet(tenantId: string, kidId: string, familyId: string | null) {
    const [purposes, current, parents] = await Promise.all([
      this.purposes(tenantId), ConsentRepository.decisions(tenantId, [kidId]), guardians(tenantId, familyId),
    ])
    const names = new Map(parents.map(g => [g.id, g.name]))
    return {
      guardians: parents,
      rows: purposes.map(p => {
        const latest = current.find(d => d.purpose_key === p.key)
        return { purpose: p, state: consentState(p, latest), since: latest?.created_at ?? null,
          by: latest ? names.get(latest.given_by_parent_id) ?? null : null }
      }),
    }
  },

  async hasConsent(tenantId: string, kidId: string, purpose: PurposeKey) {
    const [purposes, rows] = await Promise.all([
      ConsentService.purposes(tenantId), ConsentRepository.decisions(tenantId, [kidId]),
    ])
    const p = purposes.find(p => p.key === purpose)
    return !!p && consentState(p, rows.find(d => d.purpose_key === purpose)) === "granted"
  },

  async matrix(tenantId: string, classId: string) {
    return (await classData(tenantId, classId)).matrix
  },

  async contacts(tenantId: string, classId: string, mayViewFamily: (id: string) => Promise<boolean>) {
    const { kids, rows, matrix } = await classData(tenantId, classId)
    const { hasConsent } = consentChecks(matrix)
    const allowed = new Map<string, string>()
    for (const r of rows) {
      if (r.purpose_key !== "share_contacts_with_parents" || !hasConsent(r.kid_id, r.purpose_key)) continue
      const family = kids.find(k => k.id === r.kid_id)?.family_id
      if (family && await mayViewFamily(family)) allowed.set(r.given_by_parent_id, family)
    }
    const parents = await ConsentRepository.contacts(tenantId, [...allowed.keys()])
    // A guardian's grant covers only their own details. Never return the family's other contacts.
    return parents.filter(p => p.family_id && allowed.get(p.id) === p.family_id &&
      p.is_active !== false && p.has_legal_custody !== false)
      .map(p => ({ name: [p.firstname, p.lastname].join(" ").trim(), email: p.email, phone: p.phone_number }))
  },

  async staffAction(tenantId: string, kid: { id: string; family_id: string | null }, input: unknown) {
    const d = staffConsentSchema.parse(input)
    if (!(await guardians(tenantId, kid.family_id)).some(g => g.id === d.parent_id)) {
      throw new ConsentConflict("Select a current guardian of this child.")
    }
    if (d.action === "link") {
      const { path, expiresAt } = await ParentActionTokensService.issue({
        tenantId, parentId: d.parent_id, purpose: "consent", entityType: "kid", entityId: kid.id,
      })
      return { path, expiresAt }
    }
    const purposes = await ConsentService.purposes(tenantId)
    checkVersions(purposes, d.decisions)
    await ConsentRepository.paper(tenantId, d.decisions.map(row => ({
      ...row, given_by_parent_id: d.parent_id, kid_id: kid.id, document_id: d.document_id,
      method: "paper", language: d.language,
    })))
    return { ok: true }
  },

  async parentView(record: ParentActionToken) {
    if (record.purpose !== "consent" || record.entity_type !== "kid") return null
    const kid = await ConsentRepository.child(record.tenant_id, record.entity_id)
    if (!kid || !(await guardians(record.tenant_id, kid.family_id)).some(g => g.id === record.parent_id)) return null
    return { name: [kid.firstname, kid.lastname].join(" ").trim(), purposes: await ConsentService.purposes(record.tenant_id) }
  },

  // Called after token verification. The transaction independently binds the parent, child,
  // method and tenant to the single-use credential and rechecks the wording.
  async submit(input: ParentSubmission) {
    const { tenantId, kidId, decisions, language, token, signedName } = input
    checkVersions(await ConsentService.purposes(tenantId), decisions)
    const ctx = consumeContextSchema.parse(input.context)
    const saved = await ConsentRepository.submit({
      p_tenant_id: tenantId, p_token_hash: hashToken(token), p_kid_id: kidId, p_decisions: decisions,
      p_language: language, p_signed_name: signedName ?? null, p_ip: ctx.ip, p_user_agent: ctx.userAgent,
    })
    if (saved) await logActivity({ tenant_id: tenantId, actor: "guardian" }, "added", "Child consent", undefined, { id: kidId })
    return saved
  },
}

function checkVersions(purposes: Purpose[], decisions: Pick<KidConsent, "purpose_key" | "purpose_version">[]) {
  if (decisions.some(d => !purposes.some(p => p.key === d.purpose_key && p.version === d.purpose_version))) {
    throw new ConsentConflict()
  }
}
