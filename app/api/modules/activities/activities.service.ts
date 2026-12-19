import { ActivitiesRepository } from "./activities.repository"
import { Activities, CreateActivitiesDto } from "./activities.types"
import { activityEntityIdsSchema } from "./activities.validation"

export const ActivitiesService = {
  async getAll(tenantId: string): Promise<Activities[]> {
    return ActivitiesRepository.findAll(tenantId)
  },

  /** Activity about the given records only (e.g. one family and everything that belongs to it). */
  async getForEntities(tenantId: string, entityIds: string[], limit = 100): Promise<Activities[]> {
    const ids = activityEntityIdsSchema.parse([...new Set(entityIds.filter(Boolean))])
    return ActivitiesRepository.findByEntityIds(tenantId, ids, limit)
  },

  async create(input: CreateActivitiesDto): Promise<Activities> {
    return ActivitiesRepository.create(input)
  }
}
