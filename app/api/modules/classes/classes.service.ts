import { ClassesRepository } from "./classes.repository"
import type { ClassWithRelations } from "./classes.types"
import type { CreateClassInput, UpdateClassInput } from "./classes.validation"

// Every method is tenant-scoped: classes.tenant_id (migration 20261219110000).
export const ClassesService = {
  async getAllLight(tenantId: string): Promise<{ id: string; name: string }[]> {
    return ClassesRepository.findAllLight(tenantId)
  },

  async getAll(tenantId: string): Promise<ClassWithRelations[]> {
    return ClassesRepository.findAll(tenantId)
  },

  async getById(id: string, tenantId: string): Promise<ClassWithRelations> {
    const cls = await ClassesRepository.findById(id, tenantId)
    if (!cls) throw new Error("Class not found")
    return cls
  },

  async create(input: CreateClassInput, tenantId: string): Promise<ClassWithRelations> {
    const created = await ClassesRepository.create({
      tenant_id:          tenantId,
      name:               input.name,
      min_age_months:     input.min_age_months,
      max_age_months:     input.max_age_months,
      location_id:        input.location_id,
      starts_at:          input.starts_at,
      ends_at:            input.ends_at,
      capacity:           input.capacity,
      lead_user_id:       input.lead_user_id,
      assistant_user_id:  input.assistant_user_id ?? null,
      schedule:           input.schedule ?? null,
    })
    return ClassesRepository.findById(created.id, tenantId) as Promise<ClassWithRelations>
  },

  async update(id: string, tenantId: string, input: UpdateClassInput): Promise<ClassWithRelations> {
    await ClassesService.getById(id, tenantId)
    await ClassesRepository.update(id, tenantId, input)
    return ClassesRepository.findById(id, tenantId) as Promise<ClassWithRelations>
  },

  async delete(id: string, tenantId: string): Promise<void> {
    await ClassesService.getById(id, tenantId)
    return ClassesRepository.delete(id, tenantId)
  },
}
