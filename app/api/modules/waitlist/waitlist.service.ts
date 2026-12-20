import { carePercentage, type DayUnits } from "@/lib/bookings"
import { computePriority, type PriorityWeights } from "@/lib/enrollment-priority"
import { TenantSettingsService } from "../tenant_settings/tenant_settings.service"
import { WaitlistRepository } from "./waitlist.repository"
import {
  OPEN_STAGES, WAITLIST_STAGES,
  type ClassTransferEvent, type PipelineEntry, type WaitlistEntry, type WaitlistRow, type WaitlistStage,
} from "./waitlist.types"
import {
  createEnquirySchema, pipelineFilterSchema, stageSchema, updateEnquirySchema,
} from "./waitlist.validation"

export class WaitlistNotFoundError extends Error {}
export class WaitlistInvalidError extends Error {}
export class WaitlistConflictError extends Error {}

type Scoring = { weights: PriorityWeights; units: DayUnits; today: string }

async function scoring(tenantId: string, today = new Date()): Promise<Scoring> {
  const [weights, units] = await Promise.all([
    TenantSettingsService.get(tenantId, "enrollment.priority_weights"),
    TenantSettingsService.get(tenantId, "booking.day_units"),
  ])
  return { weights, units, today: today.toISOString().slice(0, 10) }
}

function scoreOf(e: Pick<WaitlistRow, "sibling_enrolled" | "employer_partner" | "created_at" | "desired_days">, s: Scoring): number {
  return computePriority(e, s.weights, s.today, s.units).total
}

/** The entry with its live score + breakdown. */
export function toPipelineEntry(e: WaitlistEntry, s: Scoring): PipelineEntry {
  return {
    ...e,
    priority: computePriority(e, s.weights, s.today, s.units),
    care_percentage: e.desired_days ? carePercentage(e.desired_days, s.units) : 0,
  }
}

/** Board/table order: stage, then highest score, then longest waiting. */
export function comparePipeline(a: PipelineEntry, b: PipelineEntry): number {
  const st = WAITLIST_STAGES.indexOf(a.stage) - WAITLIST_STAGES.indexOf(b.stage)
  if (st !== 0) return st
  if (b.priority.total !== a.priority.total) return b.priority.total - a.priority.total
  return a.created_at.localeCompare(b.created_at)
}

async function checkRefs(tenantId: string, v: { class_id?: string | null; location_id?: string | null }) {
  if (v.class_id && !(await WaitlistRepository.classInTenant(tenantId, v.class_id))) throw new WaitlistInvalidError("Class not found")
  if (v.location_id && !(await WaitlistRepository.locationInTenant(tenantId, v.location_id))) throw new WaitlistInvalidError("Location not found")
}

export const WaitlistService = {
  /** The pipeline, with live scores. Closed stages (signed/declined/withdrawn) only when asked. */
  async list(tenantId: string, rawFilter: unknown = {}, today = new Date()): Promise<PipelineEntry[]> {
    const f = pipelineFilterSchema.parse(rawFilter)
    const stages = f.stage ? [f.stage] : f.include_closed ? undefined : OPEN_STAGES
    const [rows, s] = await Promise.all([
      WaitlistRepository.list(tenantId, { classId: f.class_id, stages }),
      scoring(tenantId, today),
    ])
    return rows.map((r) => toPipelineEntry(r, s)).sort(comparePipeline)
  },

  /** The class Waitlist tab: the open pipeline rows for this class. */
  async getByClassId(tenantId: string, classId: string): Promise<PipelineEntry[]> {
    return WaitlistService.list(tenantId, { class_id: classId })
  },

  async get(tenantId: string, id: string, today = new Date()): Promise<PipelineEntry> {
    const [row, s] = await Promise.all([WaitlistRepository.findById(tenantId, id), scoring(tenantId, today)])
    if (!row) throw new WaitlistNotFoundError("Enquiry not found")
    return toPipelineEntry(row, s)
  },

  /** New enquiry for an existing child, or a new prospect family + child. */
  async create(tenantId: string, raw: unknown, today = new Date()): Promise<PipelineEntry> {
    const input = createEnquirySchema.parse(raw)
    await checkRefs(tenantId, input)
    let kidId: string
    let familyId: string | null
    if (input.kid_id) {
      const kid = await WaitlistRepository.kid(tenantId, input.kid_id)
      if (!kid) throw new WaitlistInvalidError("Child not found")
      kidId = kid.id
      familyId = kid.family_id
    } else {
      const created = await WaitlistRepository.createProspect(tenantId, input.prospect!)
      kidId = created.kidId
      familyId = created.familyId
    }
    const sibling = input.sibling_enrolled
      ?? (familyId ? await WaitlistRepository.familyHasEnrolledSibling(tenantId, familyId, kidId) : false)
    const s = await scoring(tenantId, today)
    const createdAt = s.today
    const row = {
      tenant_id: tenantId, kid_id: kidId, class_id: input.class_id, stage: input.stage,
      desired_start_date: input.desired_start_date, desired_days: input.desired_days, location_id: input.location_id,
      source: input.source, sibling_enrolled: sibling, employer_partner: input.employer_partner, notes: input.notes,
    }
    const id = await WaitlistRepository.insert({
      ...row, priority_score: scoreOf({ ...row, created_at: createdAt }, s),
    })
    return WaitlistService.get(tenantId, id, today)
  },

  /** Edits an enquiry (incl. its stage); the stored score is recomputed. */
  async update(tenantId: string, id: string, raw: unknown, today = new Date()): Promise<{ entry: PipelineEntry; before: PipelineEntry }> {
    const patch = updateEnquirySchema.parse(raw)
    const before = await WaitlistService.get(tenantId, id, today)
    await checkRefs(tenantId, patch)
    const s = await scoring(tenantId, today)
    const merged = { ...before, ...patch }
    const ok = patch.stage && patch.stage !== before.stage
      ? await WaitlistRepository.updateStageIf(tenantId, id, before.stage, { ...patch, priority_score: scoreOf(merged, s) })
      : await WaitlistRepository.update(tenantId, id, { ...patch, priority_score: scoreOf(merged, s) })
    if (!ok) throw new WaitlistConflictError("This enquiry was changed meanwhile. Reload and try again.")
    return { entry: await WaitlistService.get(tenantId, id, today), before }
  },

  /** Board drag: moves one card. Conditional on the stage the user saw. */
  async moveStage(tenantId: string, id: string, rawStage: unknown, today = new Date()): Promise<{ entry: PipelineEntry; from: WaitlistStage }> {
    const stage = stageSchema.parse(rawStage)
    const { entry, before } = await WaitlistService.update(tenantId, id, { stage }, today)
    return { entry, from: before.stage }
  },

  /**
   * Moves a child's open pipeline rows to `to` (contract sent / signed). Never moves a row
   * backwards or out of a closed stage.
   */
  async advanceForKid(tenantId: string, kidId: string, to: WaitlistStage): Promise<string[]> {
    const order = WAITLIST_STAGES.indexOf(to)
    const from = OPEN_STAGES.filter((st) => WAITLIST_STAGES.indexOf(st) < order)
    const rows = await WaitlistRepository.openForKid(tenantId, kidId, from)
    const moved: string[] = []
    for (const r of rows) {
      if (await WaitlistRepository.updateStageIf(tenantId, r.id, r.stage, { stage: to })) moved.push(r.id)
    }
    return moved
  },

  async getClassTransfersForFamily(tenantId: string, familyId: string): Promise<ClassTransferEvent[]> {
    return WaitlistRepository.findClassTransfersForFamily(tenantId, familyId)
  },

  async delete(id: string, tenantId: string): Promise<void> {
    return WaitlistRepository.delete(id, tenantId)
  },
}
