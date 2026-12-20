import { consentChecks } from "@/lib/consent"
import { ConsentConflict } from "../kid_consents/kid_consents.types"
import { ConsentService } from "../kid_consents/kid_consents.service"
import { ClassHubPostsRepository } from "./class_hub_posts.repository"
import type { ClassHubPostWithAuthor, CreateClassHubPostDto, UpdateClassHubPostDto } from "./class_hub_posts.types"

async function checkTags(tenantId: string, classId: string, ids: string[]) {
  if (!ids.length) return
  const { hasConsent } = consentChecks(await ConsentService.matrix(tenantId, classId))
  if (ids.some(id => !hasConsent(id, "photos_internal_app"))) {
    throw new ConsentConflict("Only children in this class with current in-app photo consent can be tagged.")
  }
}

export const ClassHubPostsService = {
  async getByClassId(tenantId: string, classId: string): Promise<ClassHubPostWithAuthor[]> {
    const posts = await ClassHubPostsRepository.findByClassId(tenantId, classId)
    if (!posts.some(p => p.tagged_kid_ids.length)) return posts
    const { hasConsent } = consentChecks(await ConsentService.matrix(tenantId, classId))
    return posts.map(p => ({
      ...p, tagged_kid_ids: p.tagged_kid_ids.filter(id => hasConsent(id, "photos_internal_app")),
    }))
  },

  async create(input: CreateClassHubPostDto): Promise<ClassHubPostWithAuthor> {
    await checkTags(input.tenant_id, input.class_id, input.tagged_kid_ids)
    return ClassHubPostsRepository.create(input)
  },

  async update(id: string, tenantId: string, classId: string, authorId: string, input: UpdateClassHubPostDto): Promise<ClassHubPostWithAuthor> {
    if (input.tagged_kid_ids) await checkTags(tenantId, classId, input.tagged_kid_ids)
    // A body-only PATCH leaves the tags intact. The write trigger also checks retained tags.
    return ClassHubPostsRepository.update(id, tenantId, classId, authorId, input)
  },

  async delete(id: string, tenantId: string, classId: string): Promise<void> {
    return ClassHubPostsRepository.delete(id, tenantId, classId)
  },
}
