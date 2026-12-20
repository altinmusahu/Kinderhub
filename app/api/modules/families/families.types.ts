export type Families = {
  id: string
  name: string
  status: string
  plan: string
  /** Not stored any more (column dropped later): only filled by the repository's computed reads. */
  balance?: number
  tenant_id: string
  created_at: string
}

export type FamilyWithDetails = {
  id: string
  name: string
  status: string
  plan: string
  /** Computed: issued invoices − payments, in CHF (major units). */
  balance: number
  created_at: string
  primary_contact: string | null   // firstname + lastname of first parent
  kids_count: number
  needs_custody_file: boolean      // true if a guardian has legal custody but hasn't uploaded proof yet
}

export type CreateFamiliesDto = {
  name: string
  status: string
  plan: string
  tenant_id: string
}

export type UpdateFamiliesDto = Partial<CreateFamiliesDto>

export type FamilyParent = {
  id: string
  firstname: string
  lastname: string
  phone_number: string
  address: string
  pick_up: boolean
  is_active: boolean
  date_of_birth: string
  personal_number: string
  created_at: string
  email: string | null
  work_phone_number: string | null
  has_legal_custody: boolean | null
  custody_notes: string | null
  preferred_language?: string | null
  family_id: string | null
  /** Derived: a custody document is attached to this guardian or to the family (lib/custody.ts). */
  custody_file_uploaded: boolean
}

export type FamilyKid = {
  id: string
  firstname: string
  lastname: string
  date_of_birth: string
  gender: string
  personal_number: string | null
  class_id: string | null
}

export type FamilyDetail = {
  id: string
  name: string
  status: string
  plan: string
  balance: number
  created_at: string
  parents: FamilyParent[]
  kids: FamilyKid[]
  needs_custody_file: boolean
}
