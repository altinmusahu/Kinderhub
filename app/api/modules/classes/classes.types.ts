export type Class = {
  id: string
  name: string
  min_age_months: number | null
  max_age_months: number | null
  location_id: string
  starts_at: string
  ends_at: string
  capacity: number
  lead_user_id: string
  assistant_user_id: string | null
  schedule: Record<string, unknown> | null
}

export type ClassWithRelations = Class & {
  location_name: string | null
  lead_name: string | null
  assistant_name: string | null
  enrolled_count: number
  waitlist_count: number
}

export type CreateClassDto = Omit<Class, "id"> & { tenant_id: string }
export type UpdateClassDto = Partial<Omit<Class, "id">>
