// Dietary preferences are NOT health data (no medical reason recorded): shown to anyone who can
// see the child, e.g. in the kitchen. Medical diets belong in kid_medical_notes (type "dietary").
export const DIET_PREFERENCES = ["vegetarian", "vegan", "no_pork", "no_beef", "halal", "kosher"] as const
export type DietPreference = typeof DIET_PREFERENCES[number]

export const DIET_LABELS: Record<DietPreference, string> = {
  vegetarian: "Vegetarian", vegan: "Vegan", no_pork: "No pork", no_beef: "No beef", halal: "Halal", kosher: "Kosher",
}
