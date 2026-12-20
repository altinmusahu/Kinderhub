import type { Qualification } from "@/lib/ratio-engine"

export type WorkTracking = {
  id: string
  tenant_id: string
  department_id: string | null
  start_date: string
  end_date: string | null
  responsible_user_id: string | null
  user_id: string
  position_name: string | null
  /** Ratio: null = not set yet (counts as one staff member, never as qualified). */
  qualification_level: Qualification | null
  counts_toward_ratio: boolean
  /** Pensum, 1–100. */
  employment_percentage: number | null
}

type RatioFields = "qualification_level" | "counts_toward_ratio" | "employment_percentage"
export type CreateWorkTrackingDto = Omit<WorkTracking, "id" | RatioFields> & Partial<Pick<WorkTracking, RatioFields>>

export type UpdateWorkTrackingDto = Partial<Omit<WorkTracking, "id" | "tenant_id" | "user_id">>
