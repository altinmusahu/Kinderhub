import { LocationRepository } from "./location.repository"
import type { CreateLocationInput, UpdateLocationInput } from "./location.validation"
import type { Location, LocationWithCapacity } from "./location.types"
import { capacityWarning, locationCapacity } from "@/lib/licensed-places"

function withCapacity(l: Location, classes: { location_id: string | null; capacity: number | null }[]): LocationWithCapacity {
  const c = locationCapacity(l, classes)
  return { ...l, classes_capacity: c.classes_capacity, capacity_warning: capacityWarning(c) }
}

export const LocationService = {
  async getAll(tenantId: string): Promise<Location[]> {
    return LocationRepository.findAll(tenantId)
  },

  /** Locations with their groups' total places and a warning when that exceeds the licence. */
  async getAllWithCapacity(tenantId: string): Promise<LocationWithCapacity[]> {
    const [locations, classes] = await Promise.all([LocationRepository.findAll(tenantId), LocationRepository.classCapacities(tenantId)])
    return locations.map((l) => withCapacity(l, classes))
  },

  /** One location's licence check (after a class or the licence changed). */
  async capacityOf(id: string | null | undefined, tenantId: string): Promise<LocationWithCapacity | null> {
    if (!id) return null
    const [location, classes] = await Promise.all([LocationRepository.findById(id, tenantId), LocationRepository.classCapacities(tenantId, id)])
    return location ? withCapacity(location, classes) : null
  },

  async getById(id: string, tenantId: string): Promise<Location> {
    const location = await LocationRepository.findById(id, tenantId)
    if (!location) throw new Error("Location not found")
    return location
  },

  async create(input: CreateLocationInput): Promise<Location> {
    return LocationRepository.create(input)
  },

  async update(id: string, tenantId: string, input: UpdateLocationInput): Promise<Location> {
    await LocationService.getById(id, tenantId)
    return LocationRepository.update(id, tenantId, input)
  },

  async delete(id: string, tenantId: string): Promise<void> {
    await LocationService.getById(id, tenantId)
    return LocationRepository.delete(id, tenantId)
  },
}