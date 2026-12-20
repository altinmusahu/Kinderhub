import type { ParentActionPurpose } from "./parent_action_tokens.validation"

/** A parent_action_tokens row without token_hash (the hash never leaves the repository). */
export type ParentActionToken = {
  id: string
  tenant_id: string
  parent_id: string
  purpose: ParentActionPurpose
  entity_type: string
  entity_id: string
  expires_at: string
  used_at: string | null
  used_ip: string | null
  used_user_agent: string | null
  created_at: string
}

export type IssueParentActionTokenInput = {
  tenantId: string
  parentId: string
  purpose: ParentActionPurpose
  entityType: string
  entityId: string
  /** Overrides the tenant's parent_links.ttl_hours setting. */
  ttlHours?: number
}

/** The plain token is returned once, here, to build the link. It is never stored. */
export type IssuedParentActionToken = { id: string; token: string; path: string; expiresAt: string }

export type TokenCheck =
  | { status: "valid"; record: ParentActionToken }
  | { status: "expired" | "used"; record: ParentActionToken }
  | { status: "invalid" }

export type TokenConsume =
  | { status: "consumed"; record: ParentActionToken }
  | Exclude<TokenCheck, { status: "valid" }>
