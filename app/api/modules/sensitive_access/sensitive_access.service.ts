import { SensitiveAccessRepository } from "./sensitive_access.repository"
import type { SensitiveAccessEntry, SensitiveAccessInput } from "./sensitive_access.types"
import { sensitiveAccessInputSchema } from "./sensitive_access.validation"

export const SensitiveAccessService = {
  /**
   * Record one access to sensitive data. Call it BEFORE reading or returning the data and let a
   * failure propagate: if the row can't be written, the caller must not show anything (fails
   * closed). An access that returned no child's data is not recorded.
   */
  async record(input: SensitiveAccessInput): Promise<void> {
    const v = sensitiveAccessInputSchema.parse(input)
    if (v.kidIds.length === 0) return
    await SensitiveAccessRepository.insert({
      tenant_id: v.tenantId, user_id: v.userId, resource: v.resource, action: v.action, context: v.context,
      subject_type: v.subjectType, subject_id: v.subjectId, kid_ids: v.kidIds,
    })
  },

  /** A child's access log (newest first). Callers check permission (kid_health full). */
  async listForKid(tenantId: string, kidId: string, limit = 200): Promise<SensitiveAccessEntry[]> {
    return SensitiveAccessRepository.findForKid(tenantId, kidId, limit)
  },
}
