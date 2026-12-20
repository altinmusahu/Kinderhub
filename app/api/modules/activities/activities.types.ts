export type Activities = {
  id: string
  executor_id: string
  executor_name: string
  executor_lastname: string
  activity: string
  created_at: string
  tenant_id: string
  entity_type: string | null
  entity_id: string | null
  action: string | null
  metadata: Record<string, unknown> | null
}

export type CreateActivitiesDto = {
  executor_id: string
  activity: string
  tenant_id: string
  entity_type?: string | null
  entity_id?: string | null
  action?: string | null
  metadata?: Record<string, unknown> | null
}

export type UpdateActivitiesDto = Partial<CreateActivitiesDto>