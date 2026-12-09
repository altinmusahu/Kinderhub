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
  allergy: string | null
  special: string | null
}

export type KidWithClassIdNull = {
  id: string
  firstname: string
  lastname: string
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
  allergy?: string | null
  special?: string | null
}

export type UpdateKidsDto = Partial<CreateKidsDto>