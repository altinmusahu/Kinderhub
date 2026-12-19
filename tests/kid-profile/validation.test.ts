import { describe, it, expect, vi } from "vitest"

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }))
import {
  createAllergySchema, updateAllergySchema, createMedicationPlanSchema, updateMedicationPlanSchema,
  createMedicationLogSchema, updateMedicationLogSchema, createMedicalNoteSchema,
} from "@/app/api/modules/kid_health/kid_health.validation"
import {
  createAuthorisedPickupSchema, updateAuthorisedPickupSchema, createEmergencyContactSchema, updateEmergencyContactSchema,
  createPickupRestrictionSchema, pickedUpBySchema,
} from "@/app/api/modules/kid_care/kid_care.validation"
import { upsertKidAttendanceSchema } from "@/app/api/modules/kid_attendance/kid_attendance.validation"
import { upsertClassMenuCellSchema } from "@/app/api/modules/class_menus/class_menus.validation"
import { kidDietSchema } from "@/app/api/modules/kids/kids.validation"
import { bySeverityDesc, matchingKidIds, type Severity } from "@/lib/kid-health"
import { isPickupValidOn, restrictedParentIds } from "@/app/api/modules/kid_care/kid_care.service"
import { csvCell, toCsv } from "@/lib/csv"

const ID = "11111111-1111-4111-8111-111111111111"

describe("allergy schemas", () => {
  const ok = { allergen: "Peanuts", allergen_category: "peanut", severity: "anaphylaxis" }
  it("accepts a minimal allergy and fills defaults on create", () => {
    expect(createAllergySchema.parse(ok)).toMatchObject({ has_epipen: false, verified_by_doctor: false, reaction: null, action_plan: null })
  })
  it("rejects unknown categories and severities, and blank allergens", () => {
    expect(createAllergySchema.safeParse({ ...ok, allergen_category: "nuts" }).success).toBe(false)
    expect(createAllergySchema.safeParse({ ...ok, severity: "deadly" }).success).toBe(false)
    expect(createAllergySchema.safeParse({ ...ok, allergen: "   " }).success).toBe(false)
  })
  it("an update of one field never resets the others (no defaults in update schemas)", () => {
    expect(updateAllergySchema.parse({ severity: "mild" })).toEqual({ severity: "mild" })
    expect(updateMedicationPlanSchema.parse({ dose: "5 ml" })).toEqual({ dose: "5 ml" })
    expect(updateEmergencyContactSchema.parse({ name: "Ana" })).toEqual({ name: "Ana" })
  })
})

describe("medication schemas", () => {
  const plan = { name: "Ventolin", dose: "2 puffs", start_date: "2026-12-01" }
  it("rejects an end date before the start date (create and update)", () => {
    expect(createMedicationPlanSchema.safeParse({ ...plan, end_date: "2026-11-30" }).success).toBe(false)
    expect(updateMedicationPlanSchema.safeParse({ start_date: "2026-12-10", end_date: "2026-12-01" }).success).toBe(false)
    expect(createMedicationPlanSchema.parse({ ...plan, end_date: "" })).toMatchObject({ end_date: null, as_needed: false })
  })
  it("requires a plan and a dose for an administration record, and can't move it to another plan later", () => {
    expect(createMedicationLogSchema.safeParse({ dose_given: "2 puffs" }).success).toBe(false)
    expect(createMedicationLogSchema.safeParse({ plan_id: ID, dose_given: "" }).success).toBe(false)
    expect(createMedicationLogSchema.parse({ plan_id: ID, dose_given: "2 puffs" })).toMatchObject({ plan_id: ID, witnessed_by_user_id: null })
    expect(updateMedicationLogSchema.parse({ plan_id: ID, given_by_user_id: ID, notes: "x" })).toEqual({ notes: "x" })
  })
  it("validates note types", () => {
    expect(createMedicalNoteSchema.safeParse({ type: "diagnosis", title: "x" }).success).toBe(false)
    expect(createMedicalNoteSchema.safeParse({ type: "condition", title: "Asthma" }).success).toBe(true)
  })
})

describe("pickup and contact schemas", () => {
  it("validates phone numbers and priority", () => {
    expect(createEmergencyContactSchema.parse({ name: "Ana", phone: "+41 79 123 45 67" })).toMatchObject({ priority: 1 })
    expect(createEmergencyContactSchema.safeParse({ name: "Ana", phone: "call me" }).success).toBe(false)
    expect(createEmergencyContactSchema.safeParse({ name: "Ana", phone: "0791234567", priority: 0 }).success).toBe(false)
  })
  it("rejects a pickup whose validity ends before it starts", () => {
    expect(createAuthorisedPickupSchema.safeParse({ name: "Nina", valid_from: "2026-12-19", valid_until: "2026-12-01" }).success).toBe(false)
    expect(updateAuthorisedPickupSchema.safeParse({ valid_from: "2026-12-19", valid_until: "2026-12-01" }).success).toBe(false)
    expect(createAuthorisedPickupSchema.parse({ name: "Nina", valid_from: "2026-12-19", phone: "" })).toMatchObject({ phone: null, valid_until: null })
  })
  it("needs a name for a restriction", () => {
    expect(createPickupRestrictionSchema.safeParse({ person_name: "" }).success).toBe(false)
  })
  it("check-out requires who picked the child up", () => {
    expect(upsertKidAttendanceSchema.safeParse({ kid_id: ID, action: "check_out" }).success).toBe(false)
    expect(upsertKidAttendanceSchema.safeParse({ kid_id: ID, action: "check_out", picked_up_by: { type: "guardian", id: ID } }).success).toBe(true)
    expect(upsertKidAttendanceSchema.safeParse({ kid_id: ID, action: "check_in" }).success).toBe(true)
    expect(pickedUpBySchema.safeParse({ type: "neighbour", id: ID }).success).toBe(false)
  })
})

describe("menu and diet schemas", () => {
  it("accepts only known allergen categories on a dish, de-duplicated", () => {
    expect(upsertClassMenuCellSchema.parse({ date: "2026-12-21", meal_type: "lunch", description: "Pasta", allergen_categories: ["gluten", "gluten", "milk"] }).allergen_categories).toEqual(["gluten", "milk"])
    expect(upsertClassMenuCellSchema.safeParse({ date: "2026-12-21", meal_type: "lunch", description: "Pasta", allergen_categories: ["pasta"] }).success).toBe(false)
    expect(upsertClassMenuCellSchema.parse({ date: "2026-12-21", meal_type: "lunch", description: "Soup" }).allergen_categories).toEqual([])
  })
  it("diet preferences are a fixed list", () => {
    expect(kidDietSchema.parse({ preferences: ["vegetarian", "vegetarian"] })).toEqual({ preferences: ["vegetarian"], notes: null })
    expect(kidDietSchema.safeParse({ preferences: ["peanut_free"] }).success).toBe(false)
  })
})

describe("allergen matching and ordering", () => {
  const allergies = [
    { kid_id: "a", allergen_category: "peanut" },
    { kid_id: "a", allergen_category: "milk" },
    { kid_id: "b", allergen_category: "milk" },
    { kid_id: "c", allergen_category: "other" },
  ]
  it("counts each child once, ignores 'other' and untagged dishes", () => {
    expect(matchingKidIds(["milk", "peanut"], allergies).sort()).toEqual(["a", "b"])
    expect(matchingKidIds(["gluten"], allergies)).toEqual([])
    expect(matchingKidIds(["other"], allergies)).toEqual([])
    expect(matchingKidIds([], allergies)).toEqual([])
  })
  it("sorts anaphylaxis first", () => {
    const rows: { severity: Severity; allergen: string }[] = [
      { severity: "mild", allergen: "a" }, { severity: "anaphylaxis", allergen: "b" }, { severity: "severe", allergen: "c" },
    ]
    expect(rows.sort(bySeverityDesc).map((r) => r.severity)).toEqual(["anaphylaxis", "severe", "mild"])
  })
})

describe("pickup validity", () => {
  it("is valid between from and until, inclusive; open-ended without until", () => {
    expect(isPickupValidOn({ valid_from: "2026-12-01", valid_until: "2026-12-19" }, "2026-12-19")).toBe(true)
    expect(isPickupValidOn({ valid_from: "2026-12-01", valid_until: "2026-12-18" }, "2026-12-19")).toBe(false)
    expect(isPickupValidOn({ valid_from: "2026-12-20", valid_until: null }, "2026-12-19")).toBe(false)
    expect(isPickupValidOn({ valid_from: "2026-01-01", valid_until: null }, "2026-12-19")).toBe(true)
  })
  it("collects restricted guardians", () => {
    expect([...restrictedParentIds([{ parent_id: "p1" }, { parent_id: null }])]).toEqual(["p1"])
  })
})

describe("CSV", () => {
  it("neutralises formulas and quotes separators", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)")
    expect(csvCell("a,b")).toBe('"a,b"')
    expect(toCsv([{ a: "x" }], [["A", (r) => r.a]])).toBe("\uFEFFA\r\nx\r\n")
  })
})
