export type Location = {
  id: string
  tenant_id: string
  name: string
  street: string
  house_number: string | null
  postal_code: string | null
  city: string
  country: string
  /** Places in the operating licence (Bewilligung); null = not entered. */
  licensed_places: number | null
}

/** A location with its groups' places and the licence warning (null when within the licence). */
export type LocationWithCapacity = Location & { classes_capacity: number; capacity_warning: string | null }

export type CreateLocationDto = {
  tenant_id: string
  name: string
  street: string
  house_number: string | null
  postal_code: string | null
  city: string
  country: string
  licensed_places?: number | null
}

export type UpdateLocationDto = Partial<Omit<CreateLocationDto, "tenant_id">>