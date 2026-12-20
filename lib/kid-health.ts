// Shared vocabulary for child health records and menu allergen tags. Used by Zod schemas, the
// Health tab, the class allergy card / sheet and the menu grid.

export const ALLERGEN_CATEGORIES = [
  "peanut", "tree_nut", "milk", "egg", "gluten", "soy", "fish", "shellfish", "sesame", "other",
] as const
export type AllergenCategory = typeof ALLERGEN_CATEGORIES[number]

export const ALLERGEN_LABELS: Record<AllergenCategory, string> = {
  peanut: "Peanut", tree_nut: "Tree nuts", milk: "Milk", egg: "Egg", gluten: "Gluten",
  soy: "Soy", fish: "Fish", shellfish: "Shellfish", sesame: "Sesame", other: "Other",
}

export const SEVERITIES = ["mild", "moderate", "severe", "anaphylaxis"] as const
export type Severity = typeof SEVERITIES[number]

export const SEVERITY_LABELS: Record<Severity, string> = {
  mild: "Mild", moderate: "Moderate", severe: "Severe", anaphylaxis: "Anaphylaxis",
}

/** Higher = more dangerous. Anaphylaxis first everywhere allergies are listed. */
export const SEVERITY_RANK: Record<Severity, number> = { mild: 0, moderate: 1, severe: 2, anaphylaxis: 3 }

/**
 * kid_medical_notes.type. "legacy_*" rows were imported from the old free-text kids.allergy /
 * kids.special columns (20261219130100) and need review; staff can't create new ones.
 * "dietary" is read-only legacy: diet lives only in kid_diet. Existing 'dietary' notes are retyped
 * to 'condition' by 20261220100200_medical_notes_dietary_to_condition.sql; until then they are
 * shown on the Health tab like any other note (kid_health, logged). Staff can't create new ones.
 */
export const MEDICAL_NOTE_TYPES = ["condition", "dietary", "other", "legacy_allergy", "legacy_special"] as const
export type MedicalNoteType = typeof MEDICAL_NOTE_TYPES[number]
export const EDITABLE_NOTE_TYPES = ["condition", "other"] as const satisfies readonly MedicalNoteType[]
export const LEGACY_NOTE_TYPES = ["legacy_allergy", "legacy_special"] as const satisfies readonly MedicalNoteType[]
export const isLegacyNoteType = (t: string): t is typeof LEGACY_NOTE_TYPES[number] => (LEGACY_NOTE_TYPES as readonly string[]).includes(t)
export const NOTE_TYPE_LABELS: Record<MedicalNoteType, string> = {
  condition: "Condition", dietary: "Dietary", other: "Other",
  legacy_allergy: "Imported allergy text", legacy_special: "Imported special needs text",
}

/** Sorts most dangerous first; ties by name. */
export function bySeverityDesc<T extends { severity: Severity; allergen?: string }>(a: T, b: T): number {
  return SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || (a.allergen ?? "").localeCompare(b.allergen ?? "")
}

/**
 * Children whose allergies match a dish's allergen tags. "other" on a dish never matches by
 * itself (it carries no information); "other" on a child matches nothing either.
 */
export function matchingKidIds(
  dishCategories: readonly string[],
  allergies: readonly { kid_id: string; allergen_category: string }[],
): string[] {
  const tags = new Set(dishCategories.filter((c) => c !== "other"))
  if (tags.size === 0) return []
  const ids = new Set<string>()
  for (const a of allergies) if (tags.has(a.allergen_category)) ids.add(a.kid_id)
  return [...ids]
}
