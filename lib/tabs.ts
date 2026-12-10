// Resolves a `?tab=` query value to the canonical tab name, ignoring case, so
// links like `?tab=salary`, `?tab=SALARY` and `?tab=Salary` all open the same tab.
// Links we generate ourselves (e.g. the AI assistant's deep links) always use the
// canonical casing from the component's TABS constant.
export function matchTab<T extends string>(tabs: readonly T[], value: string | null | undefined): T | null {
  if (!value) return null
  const needle = value.trim().toLowerCase()
  return tabs.find((t) => t.toLowerCase() === needle) ?? null
}
