import { SEVERITY_RANK, bySeverityDesc, isLegacyNoteType, matchingKidIds } from "@/lib/kid-health"
import { SensitiveAccessService } from "@/app/api/modules/sensitive_access/sensitive_access.service"
import type { SensitiveAccessEntry, SensitiveAction, SensitiveContext, SensitiveSubjectType } from "@/app/api/modules/sensitive_access/sensitive_access.types"
import { KidHealthRepository } from "./kid_health.repository"
import type {
  ClassAllergyEntry, HealthEntity, HealthExportRow, KidHealthRecord,
} from "./kid_health.types"
import {
  createAllergySchema, createMedicalNoteSchema, createMedicationLogSchema, createMedicationPlanSchema,
  updateAllergySchema, updateMedicalNoteSchema, updateMedicationLogSchema, updateMedicationPlanSchema,
} from "./kid_health.validation"

export class HealthNotFoundError extends Error {}
export class HealthConflictError extends Error {}

type Viewer = { tenantId: string; userId: string }

const SCHEMAS = {
  allergies: { create: createAllergySchema, update: updateAllergySchema },
  notes: { create: createMedicalNoteSchema, update: updateMedicalNoteSchema },
  medications: { create: createMedicationPlanSchema, update: updateMedicationPlanSchema },
  "medication-logs": { create: createMedicationLogSchema, update: updateMedicationLogSchema },
} as const

export const HEALTH_ENTITIES = Object.keys(SCHEMAS) as HealthEntity[]
export const isHealthEntity = (v: string): v is HealthEntity => v in SCHEMAS

/** Human label for activity entries — never the allergen, medication or note itself. */
export const HEALTH_ENTITY_LABEL: Record<HealthEntity, string> = {
  allergies: "allergy", notes: "medical note", medications: "medication plan", "medication-logs": "medication record",
}

type Subject = { type: SensitiveSubjectType; id: string }
const kidSubject = (kidId: string): Subject => ({ type: "kid", id: kidId })

/** Every health access goes through the one sensitive-data helper (sensitive_data_access_log). */
function log(v: Viewer, subject: Subject, kidIds: string[], action: SensitiveAction, context: SensitiveContext) {
  return SensitiveAccessService.record({
    tenantId: v.tenantId, userId: v.userId, resource: "kid_health", action, context,
    subjectType: subject.type, subjectId: subject.id, kidIds,
  })
}

export const KidHealthService = {
  /**
   * One child's full health record. The access-log row is written FIRST: if it can't be
   * written, nothing is returned (fails closed), so there is never an unlogged view.
   */
  async getRecord(v: Viewer, kidId: string): Promise<KidHealthRecord> {
    await log(v, kidSubject(kidId), [kidId], "view", "profile")
    const [allergies, medical_notes, plans, logs] = await Promise.all([
      KidHealthRepository.allergies.listForKid(v.tenantId, kidId),
      KidHealthRepository.notes.listForKid(v.tenantId, kidId),
      KidHealthRepository.medications.listForKid(v.tenantId, kidId),
      KidHealthRepository.medicationLogsForKid(v.tenantId, kidId),
    ])
    return {
      allergies: [...allergies].sort(bySeverityDesc),
      medical_notes,
      medication_plans: plans.map((p) => ({ ...p, logs: logs.filter((l) => l.plan_id === p.id) })),
    }
  },

  async create(v: Viewer, kidId: string, entity: HealthEntity, body: unknown) {
    const input = SCHEMAS[entity].create.parse(body)
    await log(v, kidSubject(kidId), [kidId], "edit", "profile")
    const base = { tenant_id: v.tenantId, kid_id: kidId }
    switch (entity) {
      case "allergies":
        return KidHealthRepository.allergies.insert({ ...base, ...input })
      case "notes":
        return KidHealthRepository.notes.insert({ ...base, ...input })
      case "medications":
        return KidHealthRepository.medications.insert({ ...base, ...input })
      case "medication-logs": {
        const logInput = input as ReturnType<typeof createMedicationLogSchema.parse>
        // The plan must be this child's (tenant + kid scoped lookup).
        const plan = await KidHealthRepository.medications.findForKid(v.tenantId, kidId, logInput.plan_id)
        if (!plan) throw new HealthNotFoundError("Medication plan not found")
        const today = new Date().toISOString().slice(0, 10)
        if (plan.end_date && plan.end_date < today) throw new HealthConflictError("This medication plan has ended")
        if (logInput.witnessed_by_user_id === v.userId) throw new HealthConflictError("The witness must be someone else")
        const row = await KidHealthRepository.medicationLogsTable.insert({
          ...base, ...logInput, given_at: logInput.given_at ?? new Date().toISOString(), given_by_user_id: v.userId,
        })
        return KidHealthRepository.toLog(row)
      }
    }
  },

  async update(v: Viewer, kidId: string, entity: HealthEntity, id: string, body: unknown) {
    const patch = SCHEMAS[entity].update.parse(body) as Record<string, unknown>
    await log(v, kidSubject(kidId), [kidId], "edit", "profile")
    if (entity === "medications" && (patch.start_date || patch.end_date)) {
      // Check the merged dates, not just the patch.
      const current = await KidHealthRepository.medications.findForKid(v.tenantId, kidId, id)
      if (!current) throw new HealthNotFoundError("Medication plan not found")
      const start = (patch.start_date as string | undefined) ?? current.start_date
      const end = patch.end_date === undefined ? current.end_date : (patch.end_date as string | null)
      if (end && end < start) throw new HealthConflictError("End date can't be before the start date")
    }
    const stamped = entity === "medication-logs" ? patch : { ...patch, updated_at: new Date().toISOString() }
    const table = entity === "medication-logs" ? KidHealthRepository.medicationLogsTable : KidHealthRepository[entity]
    const row = await table.update(v.tenantId, kidId, id, stamped)
    if (!row) throw new HealthNotFoundError("Record not found")
    return entity === "medication-logs" ? KidHealthRepository.toLog(row as never) : row
  },

  async remove(v: Viewer, kidId: string, entity: HealthEntity, id: string): Promise<void> {
    await log(v, kidSubject(kidId), [kidId], "edit", "profile")
    if (entity === "medications" && (await KidHealthRepository.countLogsForPlan(v.tenantId, id)) > 0) {
      throw new HealthConflictError("This plan has administration records. Set an end date instead of deleting it.")
    }
    const table = entity === "medication-logs" ? KidHealthRepository.medicationLogsTable : KidHealthRepository[entity]
    if (!(await table.remove(v.tenantId, kidId, id))) throw new HealthNotFoundError("Record not found")
  },

  /**
   * Turn a note imported from the old free-text columns into a structured allergy. The allergy is
   * written first; if the note then can't be removed, the allergy is taken back out so the child
   * never ends up with both (or neither).
   */
  async convertLegacyNote(v: Viewer, kidId: string, noteId: string, body: unknown) {
    const input = createAllergySchema.parse(body)
    const note = await KidHealthRepository.notes.findForKid(v.tenantId, kidId, noteId)
    if (!note) throw new HealthNotFoundError("Note not found")
    if (!isLegacyNoteType(note.type)) throw new HealthConflictError("Only imported notes can be converted")
    await log(v, kidSubject(kidId), [kidId], "edit", "profile")
    const allergy = await KidHealthRepository.allergies.insert({ tenant_id: v.tenantId, kid_id: kidId, ...input })
    let removed = false
    try {
      removed = await KidHealthRepository.notes.remove(v.tenantId, kidId, noteId)
    } catch (e) {
      await KidHealthRepository.allergies.remove(v.tenantId, kidId, allergy.id)
      throw e
    }
    if (!removed) {
      // Converted or deleted by someone else in the meantime: don't leave a second allergy behind.
      await KidHealthRepository.allergies.remove(v.tenantId, kidId, allergy.id)
      throw new HealthConflictError("This note was already converted or deleted. Nothing was changed.")
    }
    return allergy
  },

  /** 'dietary' notes only: shown to everyone who can see the child, so not logged. */
  async getDietaryNotes(tenantId: string, kidId: string) {
    return KidHealthRepository.dietaryNotesForKid(tenantId, kidId)
  },

  async getAccessLog(tenantId: string, kidId: string): Promise<SensitiveAccessEntry[]> {
    return SensitiveAccessService.listForKid(tenantId, kidId)
  },

  /**
   * Allergies + medical notes for every child in a class who has any, anaphylaxis first.
   * Logs one row per child actually returned (before returning).
   */
  async getClassSummary(v: Viewer, classId: string, context: "class_roster" | "allergy_sheet"): Promise<ClassAllergyEntry[]> {
    const kids = await KidHealthRepository.findClassKids(v.tenantId, classId)
    const ids = kids.map((k) => k.id)
    const [allergies, notes] = await Promise.all([
      KidHealthRepository.allergies.listForKids(v.tenantId, ids),
      KidHealthRepository.notes.listForKids(v.tenantId, ids),
    ])
    const entries = kids
      .map((k) => ({
        kid_id: k.id, firstname: k.firstname, lastname: k.lastname,
        allergies: allergies.filter((a) => a.kid_id === k.id).sort(bySeverityDesc),
        medical_notes: notes.filter((n) => n.kid_id === k.id),
      }))
      .filter((e) => e.allergies.length > 0 || e.medical_notes.length > 0)
      .sort((a, b) => {
        const top = (e: ClassAllergyEntry) => e.allergies[0] ? SEVERITY_RANK[e.allergies[0].severity] : -1
        return top(b) - top(a) || a.firstname.localeCompare(b.firstname)
      })
    await log(v, { type: "class", id: classId }, entries.map((e) => e.kid_id), context === "allergy_sheet" ? "export" : "view", context)
    return entries
  },

  /** Per meal cell: how many children in the class react to the dish's tags. Counts only, not logged. */
  async countMenuMatches(tenantId: string, classId: string, cells: { key: string; categories: string[] }[]): Promise<Record<string, number>> {
    const rows = await KidHealthRepository.findClassAllergenCategories(tenantId, classId)
    return Object.fromEntries(cells.map((c) => [c.key, matchingKidIds(c.categories, rows).length]))
  },

  /** Names of the affected children for one dish. Caller must have class health view; logged. */
  async getMenuMatchNames(v: Viewer, classId: string, categories: string[]): Promise<{ kid_id: string; name: string; allergens: string[] }[]> {
    const [rows, kids] = await Promise.all([
      KidHealthRepository.findClassAllergenCategories(v.tenantId, classId),
      KidHealthRepository.findClassKids(v.tenantId, classId),
    ])
    const ids = matchingKidIds(categories, rows)
    const tags = new Set(categories)
    const result = kids.filter((k) => ids.includes(k.id)).map((k) => ({
      kid_id: k.id,
      name: `${k.firstname} ${k.lastname}`,
      allergens: [...new Set(rows.filter((r) => r.kid_id === k.id && tags.has(r.allergen_category)).map((r) => r.allergen_category))],
    }))
    await log(v, { type: "class", id: classId }, result.map((r) => r.kid_id), "view", "menu")
    return result
  },

  /** Owner-only export of every child's health record. Logs one 'export' row per child included. */
  async exportAll(v: Viewer): Promise<HealthExportRow[]> {
    const kids = await KidHealthRepository.findAllKidsForExport(v.tenantId)
    const ids = kids.map((k) => k.id)
    const [allergies, notes, plans] = await Promise.all([
      KidHealthRepository.allergies.listForKids(v.tenantId, ids),
      KidHealthRepository.notes.listForKids(v.tenantId, ids),
      KidHealthRepository.medications.listForKids(v.tenantId, ids),
    ])
    const rows: HealthExportRow[] = []
    const included = new Set<string>()
    for (const k of kids) {
      const before = rows.length
      const base = { child: `${k.firstname} ${k.lastname}`, date_of_birth: k.date_of_birth, class: k.class_name }
      for (const a of allergies.filter((x) => x.kid_id === k.id).sort(bySeverityDesc)) {
        rows.push({ ...base, record: "allergy", title: a.allergen, category: a.allergen_category, severity: a.severity,
          details: [a.reaction && `Reaction: ${a.reaction}`, a.action_plan && `Action plan: ${a.action_plan}`, a.has_epipen && "EpiPen", a.verified_by_doctor && "Verified by doctor"].filter(Boolean).join(" · ") })
      }
      for (const n of notes.filter((x) => x.kid_id === k.id)) {
        rows.push({ ...base, record: "medical_note", title: n.title, category: n.type, severity: "", details: n.notes ?? "" })
      }
      for (const p of plans.filter((x) => x.kid_id === k.id)) {
        rows.push({ ...base, record: "medication_plan", title: p.name, category: p.route ?? "", severity: "",
          details: [`Dose: ${p.dose}`, p.as_needed ? "As needed" : p.schedule_text, p.reason && `Reason: ${p.reason}`, `From ${p.start_date}${p.end_date ? ` to ${p.end_date}` : ""}`].filter(Boolean).join(" · ") })
      }
      if (rows.length > before) included.add(k.id)
    }
    // Logged before the file leaves the server; if logging fails the export fails.
    await log(v, { type: "tenant", id: v.tenantId }, [...included], "export", "health_export")
    return rows
  },
}

