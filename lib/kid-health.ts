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

export const MEDICAL_NOTE_TYPES = ["condition", "dietary", "other"] as const
export type MedicalNoteType = typeof MEDICAL_NOTE_TYPES[number]

export const HEALTH_ACCESS_ACTIONS = ["view", "edit", "export"] as const
export type HealthAccessAction = typeof HEALTH_ACCESS_ACTIONS[number]

export const HEALTH_ACCESS_CONTEXTS = ["profile", "class_roster", "menu", "allergy_sheet", "health_export"] as const
export type HealthAccessContext = typeof HEALTH_ACCESS_CONTEXTS[number]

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
