// Where a notification about a record leads. Pure; the target page checks permissions itself.
const ROUTES: Record<string, (id: string) => string> = {
  kid: (id) => `/dashboard/kids/${id}`,
  family: (id) => `/dashboard/families/${id}`,
  class: (id) => `/dashboard/classes/${id}`,
  incident: (id) => `/dashboard/incidents/${id}`,
  concern: (id) => `/dashboard/child-protection/${id}`,
}

export function notificationHref(entityType: string | null, entityId: string | null): string | null {
  if (!entityType || !entityId) return null
  return ROUTES[entityType]?.(entityId) ?? null
}
