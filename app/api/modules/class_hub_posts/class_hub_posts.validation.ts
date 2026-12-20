import { z } from "zod"

const tags = z.array(z.string().uuid()).max(300).refine(ids => new Set(ids).size === ids.length, "Duplicate child")

export const createClassHubPostSchema = z.object({
  class_id: z.string().min(1, "Class is required"),
  tenant_id: z.string().min(1, "Tenant is required"),
  author_id: z.string().min(1, "Author is required"),
  tagged_kid_ids: tags.default([]),
  post_type: z.enum(["Daily note", "Rule", "Issue", "Info"]),
  body: z.string().min(1, "Post text is required"),
})

export const updateClassHubPostSchema = z.object({
  tagged_kid_ids: tags.optional(),
  body: z.string().min(1, "Post text is required"),
})

export type CreateClassHubPostInput = z.infer<typeof createClassHubPostSchema>
export type UpdateClassHubPostInput = z.infer<typeof updateClassHubPostSchema>
