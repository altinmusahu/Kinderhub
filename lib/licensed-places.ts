// Licensed places per location (Bewilligung) vs the places its groups offer (sum of classes.capacity).
// Pure: the API and the supervision report use it.

export type LocationCapacity = {
  location_id: string
  licensed_places: number | null
  /** Sum of the capacities of the location's classes. */
  classes_capacity: number
  /** Places over the licence (0 when within it or when no licence is entered). */
  over: number
}

export function locationCapacity(
  location: { id: string; licensed_places?: number | null },
  classes: { location_id: string | null; capacity: number | string | null }[],
): LocationCapacity {
  const classes_capacity = classes
    .filter((c) => c.location_id === location.id)
    .reduce((sum, c) => sum + (Number(c.capacity) > 0 ? Number(c.capacity) : 0), 0)
  const licensed = location.licensed_places ?? null
  return {
    location_id: location.id,
    licensed_places: licensed,
    classes_capacity,
    over: licensed !== null && classes_capacity > licensed ? classes_capacity - licensed : 0,
  }
}

/** "The groups offer 26 places but the licence allows 24." — null when within the licence. */
export function capacityWarning(c: LocationCapacity): string | null {
  return c.over > 0
    ? `The groups at this location offer ${c.classes_capacity} places, but the licence allows ${c.licensed_places}.`
    : null
}
