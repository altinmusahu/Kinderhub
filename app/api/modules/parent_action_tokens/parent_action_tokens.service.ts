import { createHash, randomBytes } from "node:crypto"
import { TenantSettingsService } from "../tenant_settings/tenant_settings.service"
import { ParentActionTokensRepository } from "./parent_action_tokens.repository"
import type {
  IssueParentActionTokenInput, IssuedParentActionToken, ParentActionToken, TokenCheck, TokenConsume,
} from "./parent_action_tokens.types"
import { consumeContextSchema, issueParentActionTokenSchema, tokenFormatSchema } from "./parent_action_tokens.validation"

export class ParentNotFoundError extends Error {
  constructor() { super("Parent not found in this organisation") }
}

/** SHA-256 (hex) of the token. The token has 256 bits of entropy, so a plain hash is enough. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex")
}

function check(record: ParentActionToken | null, now: Date): TokenCheck {
  if (!record) return { status: "invalid" }
  if (record.used_at) return { status: "used", record }
  if (new Date(record.expires_at).getTime() <= now.getTime()) return { status: "expired", record }
  return { status: "valid", record }
}

/**
 * Single-use links for parents (/p/<token>). issue() returns the plain token once; only its hash
 * is stored. verify() only looks (safe for GET and link previews); consume() uses it up, once.
 */
export const ParentActionTokensService = {
  async issue(input: IssueParentActionTokenInput, now = new Date()): Promise<IssuedParentActionToken> {
    const v = issueParentActionTokenSchema.parse(input)
    if (!(await ParentActionTokensRepository.parentInTenant(v.tenantId, v.parentId))) throw new ParentNotFoundError()
    const ttlHours = v.ttlHours ?? (await TenantSettingsService.get(v.tenantId, "parent_links")).ttl_hours
    const token = randomBytes(32).toString("base64url")
    const expiresAt = new Date(now.getTime() + ttlHours * 3_600_000).toISOString()
    const row = await ParentActionTokensRepository.insert({
      tenant_id: v.tenantId, parent_id: v.parentId, purpose: v.purpose,
      entity_type: v.entityType, entity_id: v.entityId, token_hash: hashToken(token), expires_at: expiresAt,
    })
    return { id: row.id, token, path: `/p/${token}`, expiresAt: row.expires_at }
  },

  /** Read-only: is this token usable right now? Never changes anything. */
  async verify(token: string, now = new Date()): Promise<TokenCheck> {
    if (!tokenFormatSchema.safeParse(token).success) return { status: "invalid" }
    return check(await ParentActionTokensRepository.findByHash(hashToken(token)), now)
  },

  /** Uses the token up (once). Records when, from which IP and user agent. */
  async consume(token: string, context: { ip?: string | null; userAgent?: string | null }, now = new Date()): Promise<TokenConsume> {
    if (!tokenFormatSchema.safeParse(token).success) return { status: "invalid" }
    const ctx = consumeContextSchema.parse(context)
    const hash = hashToken(token)
    const used = await ParentActionTokensRepository.markUsed(hash, now.toISOString(), ctx.ip, ctx.userAgent)
    if (used) return { status: "consumed", record: used }
    // Not updated: say why (unknown, already used or expired).
    const result = check(await ParentActionTokensRepository.findByHash(hash), now)
    return result.status === "valid" ? { status: "used", record: result.record } : result
  },
}
