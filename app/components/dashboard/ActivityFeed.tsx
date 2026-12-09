import { ActivitiesService } from "@/app/api/modules/activities/activities.service"
import { getTenant } from "@/lib/get-tenant"
import { timeAgo } from "@/components/ui/helper"

export type ActivityItem = {
  id: string
  activity: string
  created_at: string
  dotColor: string
  timeAgo: string
}

const ENTITY_COLORS: Record<string, string> = {
  Staff:                  "var(--kh-peach)",
  Department:             "var(--kh-marigold)",
  Location:               "var(--kh-sky)",
  Family:                 "var(--kh-sage)",
  Parent:                 "var(--kh-pink)",
  Child:                  "var(--kh-marigold)",
  Class:                  "var(--kh-sky)",
  "Work tracking record": "var(--kh-ink-400)",
}

function dotColor(activity: string): string {
  for (const [key, color] of Object.entries(ENTITY_COLORS)) {
    if (activity.toLowerCase().includes(key.toLowerCase())) return color
  }
  return "var(--kh-ink-300)"
}

export async function fetchActivityItems(): Promise<{ items: ActivityItem[]; error: string | null }> {
  try {
    const { tenant_id } = await getTenant()
    const raw = await ActivitiesService.getAll(tenant_id)
    const items = raw
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 50)
      .map(a => ({
        id: a.id,
        activity: a.activity,
        created_at: a.created_at,
        dotColor: dotColor(a.activity),
        timeAgo: timeAgo(a.created_at),
      }))
    return { items, error: null }
  } catch (e) {
    return { items: [], error: e instanceof Error ? e.message : String(e) }
  }
}
