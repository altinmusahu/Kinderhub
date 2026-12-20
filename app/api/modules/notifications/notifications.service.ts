import { sendEmail } from "@/lib/email"
import { TenantSettingsService } from "../tenant_settings/tenant_settings.service"
import { NotificationsRepository } from "./notifications.repository"
import type { CreateNotificationInput, Notification, NotificationList } from "./notifications.types"
import { createNotificationSchema } from "./notifications.validation"

export class NotificationRecipientError extends Error {
  constructor() { super("Recipient not found in this organisation") }
}

export const NotificationsService = {
  /**
   * Creates one notification for a user or a role in the tenant. Optionally emails it (only when
   * the tenant has notifications.email_enabled; sendEmail is a stub until a provider is set up).
   * An email failure never fails the notification.
   */
  async create(input: CreateNotificationInput): Promise<Notification> {
    return (await createNotification(input, null)) as Notification
  },

  /**
   * Like create, but at most once per (tenant, dedupeKey): returns null (and sends no email) when
   * a notification with that key exists. For scheduled jobs that may run twice.
   */
  async createOnce(input: CreateNotificationInput, dedupeKey: string): Promise<Notification | null> {
    if (!dedupeKey.trim() || dedupeKey.length > 200) throw new Error("Invalid dedupe key")
    return createNotification(input, dedupeKey)
  },

  /** Newest first, plus the unread count, for the topbar bell. */
  async listForUser(tenantId: string, userId: string, limit = 20): Promise<NotificationList> {
    const roleId = await NotificationsRepository.userRoleId(tenantId, userId)
    const [items, unread] = await Promise.all([
      NotificationsRepository.findForUser(tenantId, userId, roleId, limit),
      NotificationsRepository.countUnread(tenantId, userId, roleId),
    ])
    return { items, unread }
  },

  /** Marks one notification (or, with id null, all of them) read. Only rows the user can see. */
  async markRead(tenantId: string, userId: string, id: string | null): Promise<string[]> {
    const roleId = await NotificationsRepository.userRoleId(tenantId, userId)
    return NotificationsRepository.markRead(tenantId, userId, roleId, id)
  },
}

async function createNotification(input: CreateNotificationInput, dedupeKey: string | null): Promise<Notification | null> {
  const v = createNotificationSchema.parse(input)
  const userId = "userId" in v.recipient ? v.recipient.userId : null
  const roleId = "roleId" in v.recipient ? v.recipient.roleId : null
  const ok = userId
    ? await NotificationsRepository.userInTenant(v.tenantId, userId)
    : await NotificationsRepository.roleInTenant(v.tenantId, roleId as string)
  if (!ok) throw new NotificationRecipientError()

  const row = {
    tenant_id: v.tenantId, user_id: userId, role_id: roleId, type: v.type,
    title: v.title, body: v.body, entity_type: v.entityType, entity_id: v.entityId,
  }
  const created = dedupeKey ? await NotificationsRepository.insertOnce(row, dedupeKey) : await NotificationsRepository.insert(row)
  if (!created) return null

  if (v.email) {
    try {
      const { email_enabled } = await TenantSettingsService.get(v.tenantId, "notifications")
      if (email_enabled) {
        const to = await NotificationsRepository.recipientEmails(v.tenantId, userId, roleId)
        await Promise.all(to.map((addr) => sendEmail({
          tenantId: v.tenantId, to: addr, subject: v.title, text: v.body ?? v.title,
        })))
      }
    } catch {
      // Email is best effort; the in-app notification is already stored.
    }
  }
  return created
}
