import { KidCareRepository } from "./kid_care.repository"
import type {
  AuthorisedPickupView, CareEntity, KidAuthorisedPickup, KidCareRecord, KidPickupRestriction, PickupOption, PickupPersonType,
} from "./kid_care.types"
import {
  PICKUP_PHOTO_MAX_BYTES, PICKUP_PHOTO_TYPES,
  createAuthorisedPickupSchema, createEmergencyContactSchema, createPickupRestrictionSchema,
  updateAuthorisedPickupSchema, updateEmergencyContactSchema, updatePickupRestrictionSchema,
} from "./kid_care.validation"

export class CareNotFoundError extends Error {}
export class CareInvalidError extends Error {}
/** Check-out refused: the person isn't (or is no longer) allowed to collect the child. */
export class PickupNotAllowedError extends Error {}

type Kid = { id: string; family_id: string | null }

const SCHEMAS = {
  contacts: { create: createEmergencyContactSchema, update: updateEmergencyContactSchema },
  authorised: { create: createAuthorisedPickupSchema, update: updateAuthorisedPickupSchema },
  restrictions: { create: createPickupRestrictionSchema, update: updatePickupRestrictionSchema },
} as const
export const isCareEntity = (v: string): v is CareEntity => v in SCHEMAS
export const CARE_ENTITY_LABEL: Record<CareEntity, "Emergency contact" | "Authorised pickup" | "Pickup restriction"> = {
  contacts: "Emergency contact", authorised: "Authorised pickup", restrictions: "Pickup restriction",
}

const todayIso = () => new Date().toISOString().slice(0, 10)
export function isPickupValidOn(p: Pick<KidAuthorisedPickup, "valid_from" | "valid_until">, date: string): boolean {
  return p.valid_from <= date && (!p.valid_until || p.valid_until >= date)
}

/** Guardians are implicit pickups unless their pickup flag is off or a restriction names them. */
export function restrictedParentIds(restrictions: Pick<KidPickupRestriction, "parent_id">[]): Set<string> {
  return new Set(restrictions.map((r) => r.parent_id).filter((x): x is string => !!x))
}

async function checkReferences(tenantId: string, kid: Kid, input: Record<string, unknown>) {
  const parentId = (input.parent_id ?? input.created_by_parent_id) as string | null | undefined
  if (parentId) {
    const guardians = kid.family_id ? await KidCareRepository.findGuardians(tenantId, kid.family_id) : []
    if (!guardians.some((g) => g.id === parentId)) throw new CareInvalidError("That guardian isn't part of this child's family")
  }
  const documentId = input.document_id as string | null | undefined
  if (documentId && !(await KidCareRepository.documentBelongsToKid(tenantId, documentId, kid.id, kid.family_id))) {
    throw new CareInvalidError("That document isn't attached to this child or family")
  }
}

async function withPhotos(rows: KidAuthorisedPickup[], date = todayIso()): Promise<AuthorisedPickupView[]> {
  const urls = await KidCareRepository.signPhotos(rows.map((r) => r.photo_path).filter((p): p is string => !!p))
  return rows.map((r) => ({ ...r, photo_url: r.photo_path ? urls.get(r.photo_path) ?? null : null, is_valid_today: isPickupValidOn(r, date) }))
}

export const KidCareService = {
  async getRecord(tenantId: string, kid: Kid): Promise<KidCareRecord> {
    const [guardians, emergency_contacts, pickups, restrictions] = await Promise.all([
      kid.family_id ? KidCareRepository.findGuardians(tenantId, kid.family_id) : Promise.resolve([]),
      KidCareRepository.contacts.listForKid(tenantId, kid.id),
      KidCareRepository.authorised.listForKid(tenantId, kid.id),
      KidCareRepository.restrictions.listForKid(tenantId, kid.id),
    ])
    const restricted = restrictedParentIds(restrictions)
    return {
      guardians: guardians.map((g) => ({ ...g, restricted: restricted.has(g.id) })),
      emergency_contacts,
      authorised_pickups: await withPhotos(pickups),
      restrictions,
    }
  },

  async getRestrictions(tenantId: string, kidId: string): Promise<KidPickupRestriction[]> {
    return KidCareRepository.restrictions.listForKid(tenantId, kidId)
  },

  async create(tenantId: string, userId: string, kid: Kid, entity: CareEntity, body: unknown) {
    const input = SCHEMAS[entity].create.parse(body) as Record<string, unknown>
    await checkReferences(tenantId, kid, input)
    const extra = entity === "restrictions" ? { created_by: userId } : {}
    return KidCareRepository[entity].insert({ ...input, ...extra, tenant_id: tenantId, kid_id: kid.id })
  },

  async update(tenantId: string, kid: Kid, entity: CareEntity, id: string, body: unknown) {
    const patch = SCHEMAS[entity].update.parse(body) as Record<string, unknown>
    await checkReferences(tenantId, kid, patch)
    if (entity === "authorised" && (patch.valid_from || patch.valid_until !== undefined)) {
      const current = await KidCareRepository.authorised.findForKid(tenantId, kid.id, id)
      if (!current) throw new CareNotFoundError("Not found")
      const from = (patch.valid_from as string | undefined) ?? current.valid_from
      const until = patch.valid_until === undefined ? current.valid_until : (patch.valid_until as string | null)
      if (until && until < from) throw new CareInvalidError("“Valid until” can't be before “valid from”")
    }
    const stamped = entity === "restrictions" ? patch : { ...patch, updated_at: new Date().toISOString() }
    const row = await KidCareRepository[entity].update(tenantId, kid.id, id, stamped)
    if (!row) throw new CareNotFoundError("Not found")
    return row
  },

  async remove(tenantId: string, kid: Kid, entity: CareEntity, id: string): Promise<{ name: string }> {
    const existing = await KidCareRepository[entity].findForKid(tenantId, kid.id, id)
    if (!existing) throw new CareNotFoundError("Not found")
    await KidCareRepository[entity].remove(tenantId, kid.id, id)
    if (entity === "authorised") {
      const path = (existing as KidAuthorisedPickup).photo_path
      if (path) await KidCareRepository.removePhoto(path)
    }
    const name = "name" in existing ? (existing as { name: string }).name : (existing as KidPickupRestriction).person_name
    return { name }
  },

  async setPhoto(tenantId: string, kid: Kid, pickupId: string, file: File): Promise<AuthorisedPickupView> {
    if (!PICKUP_PHOTO_TYPES.includes(file.type as (typeof PICKUP_PHOTO_TYPES)[number])) throw new CareInvalidError("Use a JPG, PNG or WebP photo")
    if (file.size > PICKUP_PHOTO_MAX_BYTES) throw new CareInvalidError("The photo must be 5 MB or smaller")
    const current = await KidCareRepository.authorised.findForKid(tenantId, kid.id, pickupId)
    if (!current) throw new CareNotFoundError("Not found")
    const path = KidCareRepository.photoPath(tenantId, kid.id, file.name)
    await KidCareRepository.uploadPhoto(path, file)
    const row = await KidCareRepository.authorised.update(tenantId, kid.id, pickupId, { photo_path: path, updated_at: new Date().toISOString() })
    if (current.photo_path) await KidCareRepository.removePhoto(current.photo_path)
    return (await withPhotos([row!]))[0]
  },

  /** Who may collect the child on `date`, plus any restrictions to show as a warning. */
  async getPickupOptions(tenantId: string, kid: Kid, date = todayIso()): Promise<{ options: PickupOption[]; restrictions: KidPickupRestriction[] }> {
    const [guardians, pickups, restrictions] = await Promise.all([
      kid.family_id ? KidCareRepository.findGuardians(tenantId, kid.family_id) : Promise.resolve([]),
      KidCareRepository.authorised.listForKid(tenantId, kid.id),
      KidCareRepository.restrictions.listForKid(tenantId, kid.id),
    ])
    const restricted = restrictedParentIds(restrictions)
    const valid = await withPhotos(pickups.filter((p) => isPickupValidOn(p, date)), date)
    const options: PickupOption[] = [
      ...guardians.filter((g) => g.pick_up && !restricted.has(g.id)).map((g) => ({
        type: "guardian" as const, id: g.id, name: g.name, relation: "Guardian", phone: g.phone_number, photo_url: null, id_check_note: null,
      })),
      ...valid.map((p) => ({
        type: "authorised_pickup" as const, id: p.id, name: p.name, relation: p.relation, phone: p.phone, photo_url: p.photo_url, id_check_note: p.id_check_note,
      })),
    ]
    return { options, restrictions }
  },

  /** Server-side re-check at check-out: the chosen person must still be an allowed option. */
  async resolvePickup(tenantId: string, kid: Kid, choice: { type: PickupPersonType; id: string }, date = todayIso()): Promise<PickupOption> {
    const { options } = await KidCareService.getPickupOptions(tenantId, kid, date)
    const match = options.find((o) => o.type === choice.type && o.id === choice.id)
    if (!match) throw new PickupNotAllowedError("This person isn't authorised to pick up this child today")
    return match
  },
}
