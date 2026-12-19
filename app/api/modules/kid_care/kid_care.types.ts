// Emergency contacts, authorised pickups and pickup restrictions for a child. Family data, not
// health data: visible to whoever may see the child, edited by whoever may edit the family.

export type KidEmergencyContact = {
  id: string
  tenant_id: string
  kid_id: string
  name: string
  relation: string | null
  phone: string
  priority: number
  notes: string | null
  created_at: string
  updated_at: string
}

export type KidAuthorisedPickup = {
  id: string
  tenant_id: string
  kid_id: string
  name: string
  relation: string | null
  phone: string | null
  photo_path: string | null
  id_check_note: string | null
  valid_from: string
  valid_until: string | null
  created_by_parent_id: string | null
  created_at: string
  updated_at: string
}

export type KidPickupRestriction = {
  id: string
  tenant_id: string
  kid_id: string
  person_name: string
  parent_id: string | null
  note: string | null
  document_id: string | null
  created_by: string | null
  created_at: string
}

export type Guardian = {
  id: string
  name: string
  phone_number: string | null
  pick_up: boolean
  has_legal_custody: boolean | null
}

export type AuthorisedPickupView = KidAuthorisedPickup & { photo_url: string | null; is_valid_today: boolean }

export type KidCareRecord = {
  guardians: (Guardian & { restricted: boolean })[]
  emergency_contacts: KidEmergencyContact[]
  authorised_pickups: AuthorisedPickupView[]
  restrictions: KidPickupRestriction[]
}

export type PickupPersonType = "guardian" | "authorised_pickup"

export type PickupOption = {
  type: PickupPersonType
  id: string
  name: string
  relation: string | null
  phone: string | null
  photo_url: string | null
  id_check_note: string | null
}

export type CareEntity = "contacts" | "authorised" | "restrictions"
