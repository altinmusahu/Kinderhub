// Diet is read and written only through kid_diet. Dietary preferences are NOT health data (no
// medical reason recorded): shown to anyone who can see the child, e.g. in the kitchen. A diet
// with a medical reason is health data: record it on the Health tab (allergy or 'condition' note).
export const DIET_PREFERENCES = ["vegetarian", "vegan", "no_pork", "no_beef", "halal", "kosher"] as const
export type DietPreference = typeof DIET_PREFERENCES[number]

export const DIET_LABELS: Record<DietPreference, string> = {
  vegetarian: "Vegetarian", vegan: "Vegan", no_pork: "No pork", no_beef: "No beef", halal: "Halal", kosher: "Kosher",
}
