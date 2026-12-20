import { z } from "zod"
import { QUALIFICATION_LEVELS } from "@/lib/ratio-engine"

/** The ratio fields of a work_tracking row (staff ratio engine). */
export const ratioFieldsSchema = z.object({
  qualification_level: z.enum(QUALIFICATION_LEVELS, { message: "Unknown qualification level" }).nullable(),
  counts_toward_ratio: z.boolean(),
  employment_percentage: z.coerce.number().gt(0, "Pensum must be more than 0%").max(100, "Pensum can't exceed 100%").nullable(),
})

export const createWorkTrackingSchema = z.object({
  tenant_id: z.string().uuid("Invalid tenant ID"),
  department_id: z.string().uuid("Invalid department ID").nullable().optional().default(null),
  start_date: z.string().min(1, "Start date is required"),
  end_date: z.string().nullable().optional().default(null),
  responsible_user_id: z.string().uuid("Invalid user ID").nullable().optional().default(null),
  user_id: z.string().uuid("Invalid user ID"),
  position_name: z.string().nullable().optional().default(null),
  qualification_level: ratioFieldsSchema.shape.qualification_level.optional().default(null),
  counts_toward_ratio: z.boolean().optional().default(true),
  employment_percentage: ratioFieldsSchema.shape.employment_percentage.optional().default(null),
})

export const updateWorkTrackingSchema = z.object({
  department_id: z.string().uuid().nullable().optional(),
  start_date: z.string().min(1).optional(),
  end_date: z.string().nullable().optional(),
  responsible_user_id: z.string().uuid().nullable().optional(),
  position_name: z.string().nullable().optional(),
  qualification_level: ratioFieldsSchema.shape.qualification_level.optional(),
  counts_toward_ratio: z.boolean().optional(),
  employment_percentage: ratioFieldsSchema.shape.employment_percentage.optional(),
})

export type CreateWorkTrackingInput = z.infer<typeof createWorkTrackingSchema>
export type UpdateWorkTrackingInput = z.infer<typeof updateWorkTrackingSchema>

/** POST /api/users/:id/work-tracking: a new position record (closes the current one). */
export const newPositionSchema = z.object({
  position_name: z.string().trim().max(120).nullish().transform((v) => v || null),
  start_date: z.string().date("Use a valid start date"),
  department_id: z.string().uuid().nullish().transform((v) => v ?? null),
  qualification_level: ratioFieldsSchema.shape.qualification_level.optional().default(null),
  counts_toward_ratio: z.boolean().optional().default(true),
  employment_percentage: ratioFieldsSchema.shape.employment_percentage.optional().default(null),
})

