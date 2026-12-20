export type Kids = {
  id: string
  firstname: string
  lastname: string
  date_of_birth: string
  personal_number: string | null
  gender: string
  created_at: string
  class_id: string | null
  family_id: string
  /** 'prospect' (enquiry, not yet signed) | 'enrolled' | 'left'. Kept in step by kid_bookings. */
  status?: KidStatus
}

export const KID_STATUSES = ["prospect", "enrolled", "left"] as const
export type KidStatus = typeof KID_STATUSES[number]


export type KidWithClassIdNull = {
  id: string
  firstname: string
  lastname: string
  date_of_birth: string | null
}

export type CreateKidsDto = {
  firstname: string
  family_id: string
  lastname: string
  date_of_birth: string
  personal_number: string | null
  gender: string
  class_id: string | null
  tenant_id: string
}

export type UpdateKidsDto = Partial<CreateKidsDto>
export type KidDiet = {
  preferences: string[]
  notes: string | null
  updated_at: string | null
}

export type KidProfile = Kids & {
  family_name: string | null
  class_name: string | null
  waitlisted_class_names: string[]
}

/** Children export (Settings → Data & privacy). Never contains health data. */
export type KidExportRow = {
  firstname: string
  lastname: string
  date_of_birth: string | null
  gender: string | null
  class: string | null
  family: string | null
  external_reference: string | null
}
