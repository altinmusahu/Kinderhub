export type Notification = {
  id: string
  tenant_id: string
  user_id: string | null
  role_id: string | null
  type: string
  title: string
  body: string | null
  entity_type: string | null
  entity_id: string | null
  read_at: string | null
  created_at: string
}

/** Exactly one recipient: one user, or everyone with a role (one shared row). */
export type NotificationRecipient = { userId: string } | { roleId: string }

export type CreateNotificationInput = {
  tenantId: string
  recipient: NotificationRecipient
  type: string
  title: string
  body?: string | null
  entityType?: string | null
  entityId?: string | null
  /** Also email it, if the tenant's notifications.email_enabled setting is on. */
  email?: boolean
}

export type NotificationList = { items: Notification[]; unread: number }
