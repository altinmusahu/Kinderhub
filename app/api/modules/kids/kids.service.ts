import { KidsRepository } from "./kids.repository"
import { CreateKidsDto, KidDiet, KidExportRow, KidProfile, Kids, KidWithClassIdNull, UpdateKidsDto } from "./kids.types"
import { kidDietSchema } from "./kids.validation"

export const KidsService = {
  async getAll(tenantId: string): Promise<Kids[]> {
    return KidsRepository.findAll(tenantId)
  },

  async getKidsWithClassIdNull(tenantId: string) : Promise<KidWithClassIdNull[]> {
    return KidsRepository.findKidsByClassIdNullable(tenantId);
  },

  async getKidsByClassId(tenant_id: string, class_id: string) : Promise<Kids[]> {
    return KidsRepository.findKidsByClassId(tenant_id, class_id);
  },

  async getProfile(id: string, tenantId: string): Promise<KidProfile | null> {
    return KidsRepository.findProfile(id, tenantId)
  },

  async getDiet(tenantId: string, kidId: string): Promise<KidDiet> {
    return (await KidsRepository.findDiet(tenantId, kidId)) ?? { preferences: [], notes: null, updated_at: null }
  },

  async saveDiet(tenantId: string, kidId: string, userId: string, body: unknown): Promise<KidDiet> {
    return KidsRepository.saveDiet(tenantId, kidId, userId, kidDietSchema.parse(body))
  },

  /** Children export rows (no health data). familyIds limits it for own_only roles. */
  async getExportRows(tenantId: string, familyIds?: string[]): Promise<KidExportRow[]> {
    return KidsRepository.findAllForExport(tenantId, familyIds)
  },

  async getById(id: string, tenantId: string): Promise<Kids> {
    const dept = await KidsRepository.findById(id, tenantId)
    if (!dept) throw new Error("Department not found")
    return dept
  },

  async getFamilyParents(id: string, tenantId: string): Promise<{ id: string; firstname: string; lastname: string }[]> {
    return KidsRepository.findFamilyParentsByKidId(id, tenantId)
  },

  async create(input: CreateKidsDto): Promise<Kids> {
    return KidsRepository.create(input)
  },

  async update(id: string, tenantId: string, input: UpdateKidsDto): Promise<Kids> {
    await KidsService.getById(id, tenantId)
    return KidsRepository.update(id, tenantId, input)
  },

  async delete(id: string, tenantId: string): Promise<void> {
    await KidsService.getById(id, tenantId)
    return KidsRepository.delete(id, tenantId)
  },
}