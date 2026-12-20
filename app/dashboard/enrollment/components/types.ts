import type { DayUnits, Weekday } from "@/lib/bookings"
import type { PriorityWeights } from "@/lib/enrollment-priority"

export type ClassOption = { id: string; name: string; capacity: number; weekdays: Weekday[] }
export type Option = { id: string; name: string }
export type TemplateOption = Option & { is_default: boolean; language?: string }
export type CurrencyOption = { id: string; currency: string }
export type KidOption = { id: string; name: string; date_of_birth: string | null }

export type EnrollmentContext = {
  classes: ClassOption[]
  locations: Option[]
  templates: TemplateOption[]
  currencies: CurrencyOption[]
  kids: KidOption[]
  weights: PriorityWeights
  units: DayUnits
  canEdit: boolean
  canDelete: boolean
  canEditSettings: boolean
}

/** Reads `{ error }` from a failed response. */
export async function errorOf(res: Response, fallback = "Something went wrong"): Promise<string> {
  const body = await res.json().catch(() => null)
  return (body && typeof body.error === "string" && body.error) || fallback
}
