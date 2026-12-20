import { z } from "zod"

// Stored capitalised, as existing rows are. "Prospect" = an enquiry not yet under contract.
export const FAMILY_STATUSES = ["Active", "Waitlist", "Paused", "Inactive", "Prospect"] as const
export type FamilyStatus = typeof FAMILY_STATUSES[number]

export const createFamiliesSchema = z.object({
  name: z.string().min(1, "Name is required"),
  status: z.enum(FAMILY_STATUSES, { message: "Unknown family status" }),
  // The label that selects the family's tariff (tariffs.name) in the monthly invoice run.
  plan: z.string().min(1, "Plan is required"),
  tenant_id: z.string().min(1, "Tenant is required")
})

export const updateFamiliesSchema = createFamiliesSchema.partial()

export type CreateDepartmentInput = z.infer<typeof createFamiliesSchema>
export type UpdateDepartmentInput = z.infer<typeof updateFamiliesSchema>