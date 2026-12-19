import { z } from "zod"

// Body of PUT /api/kids/:classId/kids/:kidId. An empty body is a plain enrollment.
export const enrollKidSchema = z
  .object({
    override_age_range: z.boolean().optional().default(false),
    override_reason: z.string().trim().max(500, "Keep the reason under 500 characters").optional(),
  })
  .superRefine((value, ctx) => {
    if (value.override_age_range && (!value.override_reason || value.override_reason.length < 5)) {
      ctx.addIssue({ code: "custom", path: ["override_reason"], message: "Give a reason for overriding the age range (at least 5 characters)" })
    }
  })

export const overrideTypeSchema = z.enum(["age_range"])

export type EnrollKidInput = z.infer<typeof enrollKidSchema>
