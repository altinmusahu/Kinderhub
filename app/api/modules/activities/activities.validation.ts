import { z } from "zod"

export const createActivitiesSchema = z.object({
    executor_id: z.string().min(1, "Executor is required"),
    activity: z.string().min(1, "Activity is required"),
    tenant_id: z.string().min(1, "Tenant is required"),
    entity_type: z.string().nullable().optional(),
    entity_id: z.string().uuid().nullable().optional(),
    action: z.string().nullable().optional(),
    metadata: z.record(z.string(), z.unknown()).nullable().optional(),
})

/**
 * logActivity()'s optional extras. action: a lowercase verb (activities.action). metadata: a small
 * flat object of ids / statuses / counts (activities.metadata) — never sensitive data (D6).
 */
const metadataValue = z.union([z.string().max(200), z.number(), z.boolean(), z.null()])
export const activityExtraSchema = z.object({
    action: z.string().regex(/^[a-z][a-z_]{0,39}$/, "Unknown activity action").optional(),
    metadata: z.record(z.string().regex(/^[a-z][a-z_]{0,39}$/), metadataValue)
        .refine((m) => Object.keys(m).length <= 20, "Too many metadata keys")
        .optional(),
}).strict()
export type ActivityExtra = z.input<typeof activityExtraSchema>

// Filter for ActivitiesRepository.findByEntityIds: a bounded list of record ids.
export const activityEntityIdsSchema = z.array(z.string().uuid()).max(500)

export const updateActivitiesSchema = createActivitiesSchema.partial()

export type CreateActivitiesInput = z.infer<typeof createActivitiesSchema>
export type UpdateActivitiesInput = z.infer<typeof updateActivitiesSchema>