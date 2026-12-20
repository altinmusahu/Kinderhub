import { supabaseAdmin } from "@/lib/supabase-admin"
import { Activities, CreateActivitiesDto } from "./activities.types"

const ACTIVITY_COLUMNS = `
  id,
  activity,
  created_at,
  executor_id,
  tenant_id,
  entity_type,
  entity_id,
  action,
  metadata,
  users!activities_executor_id_fkey (
    name,
    lastname
  )
`

type ActivityRow = {
  id: string
  activity: string
  created_at: string
  executor_id: string | null
  tenant_id: string
  entity_type: string | null
  entity_id: string | null
  action: string | null
  metadata: Record<string, unknown> | null
  users: { name: string; lastname: string }[] | { name: string; lastname: string } | null
}

function toActivity(item: ActivityRow): Activities {
  const executor = Array.isArray(item.users) ? item.users[0] : item.users
  return {
    id: item.id,
    executor_id: item.executor_id,
    executor_name: executor?.name ?? "",
    executor_lastname: executor?.lastname ?? "",
    activity: item.activity,
    created_at: item.created_at,
    tenant_id: item.tenant_id,
    entity_type: item.entity_type ?? null,
    entity_id: item.entity_id ?? null,
    action: item.action ?? null,
    metadata: item.metadata ?? null,
  }
}

export const ActivitiesRepository = {

    async findAll(tenantId: string): Promise<Activities[]> {
        const { data, error } = await supabaseAdmin
            .from("activities")
            .select(ACTIVITY_COLUMNS)
            .eq("tenant_id", tenantId)

        if (error) throw new Error(error.message)

        return ((data ?? []) as unknown as ActivityRow[]).map(toActivity)
    },

    // Activities about any of the given records (by activities.entity_id), newest first.
    async findByEntityIds(tenantId: string, entityIds: string[], limit = 100): Promise<Activities[]> {
        if (entityIds.length === 0) return []
        const { data, error } = await supabaseAdmin
            .from("activities")
            .select(ACTIVITY_COLUMNS)
            .eq("tenant_id", tenantId)
            .in("entity_id", entityIds)
            .order("created_at", { ascending: false })
            .limit(limit)

        if (error) throw new Error(error.message)

        return ((data ?? []) as unknown as ActivityRow[]).map(toActivity)
    },

    async create(payload: CreateActivitiesDto): Promise<Activities> {
        const { data, error } = await supabaseAdmin
            .from("activities")
            .insert([payload])
            .select()
            .single()
        if (error) throw new Error(error.message)
        return data
    }
}
