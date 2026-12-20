// Staff compliance checks: which checks each staff member needs, and whether each one is OK,
// expiring, expired, missing or not yet verified. Pure: used by the service, the daily job, the
// UI and the tests. Dates are local (Europe/Zurich) YYYY-MM-DD strings.

export const STAFF_CHECK_TYPES = [
  "diploma", "first_aid", "pediatric_first_aid", "criminal_record_extract",
  "special_criminal_record_extract", "food_hygiene", "work_permit", "other",
] as const
export type StaffCheckType = typeof STAFF_CHECK_TYPES[number]

export const STAFF_CHECK_LABELS: Record<StaffCheckType, string> = {
  diploma: "Diploma / qualification",
  first_aid: "First aid",
  pediatric_first_aid: "Paediatric first aid",
  criminal_record_extract: "Criminal record extract",
  special_criminal_record_extract: "Special criminal record extract",
  food_hygiene: "Food hygiene",
  work_permit: "Work permit",
  other: "Other",
}

/**
 * Criminal-record extracts (Privatauszug / Sonderprivatauszug): only "checked, date, by whom,
 * result, next due" is kept. No file, no notes.
 */
export const CRIMINAL_RECORD_TYPES = ["criminal_record_extract", "special_criminal_record_extract"] as const satisfies readonly StaffCheckType[]
export function isCriminalRecordType(type: string): boolean {
  return (CRIMINAL_RECORD_TYPES as readonly string[]).includes(type)
}

export const CRIMINAL_RECORD_RESULTS = ["no_entries", "entries_reviewed"] as const
export type CriminalRecordResult = typeof CRIMINAL_RECORD_RESULTS[number]
export const CRIMINAL_RECORD_RESULT_LABELS: Record<CriminalRecordResult, string> = {
  no_entries: "No entries",
  entries_reviewed: "Entries reviewed by management",
}

export type ComplianceRules = {
  /** Checks every active staff member needs. */
  required_for_all: StaffCheckType[]
  /** Extra checks per role (roles.id). */
  required_by_role: { role_id: string; types: StaffCheckType[] }[]
  /** Months until a check must be renewed, counted from issued_on; null = no expiry unless an expiry date is entered. */
  renewal_months: Record<StaffCheckType, number | null>
  /** "Expiring" window. */
  expiring_within_days: number
  /** The new-hire report covers people whose first start date is at most this many days ago (and future starters). */
  new_hire_days: number
}

/** Placeholders: each Kita sets what its canton and its own policy require. */
export const DEFAULT_COMPLIANCE_RULES: ComplianceRules = {
  required_for_all: ["criminal_record_extract", "special_criminal_record_extract", "pediatric_first_aid"],
  required_by_role: [],
  renewal_months: {
    diploma: null,
    first_aid: 24,
    pediatric_first_aid: 24,
    criminal_record_extract: 36,
    special_criminal_record_extract: 36,
    food_hygiene: null,
    work_permit: null,
    other: null,
  },
  expiring_within_days: 60,
  new_hire_days: 90,
}

export type CheckStatus = "ok" | "expiring" | "unverified" | "missing" | "expired"
/** Higher = worse. */
export const CHECK_STATUS_ORDER: Record<CheckStatus, number> = { ok: 0, expiring: 1, unverified: 2, missing: 3, expired: 4 }
export const CHECK_STATUS_LABELS: Record<CheckStatus, string> = {
  ok: "OK", expiring: "Expiring", unverified: "Not verified", missing: "Missing", expired: "Expired",
}

/** The fields the status logic needs. */
export type CheckItemLite = {
  id: string
  user_id: string
  type: StaffCheckType
  issued_on: string
  expires_on: string | null
  verified_at: string | null
}

export type StaffCheckLine<I extends CheckItemLite = CheckItemLite> = {
  type: StaffCheckType
  required: boolean
  status: CheckStatus
  /** The latest item of this type (null = missing). */
  item: I | null
  due: string | null
}

export type StaffComplianceStatus<I extends CheckItemLite = CheckItemLite> = {
  user_id: string
  status: CheckStatus
  /** Required types first (in catalogue order), then other types the person has. */
  lines: StaffCheckLine<I>[]
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Calendar months later; the 31st becomes the month's last day (31/01 + 1 month = 28/02). */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number)
  const total = y * 12 + (m - 1) + months
  const ny = Math.floor(total / 12)
  const nm = total % 12
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate()
  return `${ny}-${String(nm + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`
}

/** Expiry from the renewal interval, when the user didn't enter one. */
export function defaultExpiry(rules: ComplianceRules, type: StaffCheckType, issuedOn: string): string | null {
  const months = rules.renewal_months[type]
  return months ? addMonths(issuedOn, months) : null
}

export function requiredTypesFor(rules: ComplianceRules, roleId: string | null): StaffCheckType[] {
  const set = new Set<StaffCheckType>(rules.required_for_all)
  for (const r of rules.required_by_role) if (roleId && r.role_id === roleId) r.types.forEach((t) => set.add(t))
  return STAFF_CHECK_TYPES.filter((t) => set.has(t))
}

/** Renewing adds a row: the latest issued_on wins (then the later expiry). */
export function latestByType<I extends CheckItemLite>(items: I[]): Map<StaffCheckType, I> {
  const out = new Map<StaffCheckType, I>()
  for (const it of items) {
    const cur = out.get(it.type)
    if (!cur || it.issued_on > cur.issued_on || (it.issued_on === cur.issued_on && (it.expires_on ?? "9999") > (cur.expires_on ?? "9999"))) {
      out.set(it.type, it)
    }
  }
  return out
}

export function itemStatus(item: CheckItemLite, today: string, rules: ComplianceRules): Exclude<CheckStatus, "missing"> {
  if (item.expires_on && item.expires_on < today) return "expired"
  if (!item.verified_at) return "unverified"
  if (item.expires_on && item.expires_on <= addDays(today, rules.expiring_within_days)) return "expiring"
  return "ok"
}

export function worstCheckStatus(statuses: CheckStatus[]): CheckStatus {
  return statuses.reduce<CheckStatus>((w, s) => (CHECK_STATUS_ORDER[s] > CHECK_STATUS_ORDER[w] ? s : w), "ok")
}

export function staffStatus<I extends CheckItemLite>(
  staff: { id: string; role_id: string | null },
  items: I[],
  rules: ComplianceRules,
  today: string,
): StaffComplianceStatus<I> {
  const latest = latestByType(items.filter((i) => i.user_id === staff.id))
  const required = requiredTypesFor(rules, staff.role_id)
  const types = [...required, ...STAFF_CHECK_TYPES.filter((t) => !required.includes(t) && latest.has(t))]
  const lines = types.map((type): StaffCheckLine<I> => {
    const item = latest.get(type) ?? null
    return {
      type,
      required: required.includes(type),
      status: item ? itemStatus(item, today, rules) : "missing",
      item,
      due: item?.expires_on ?? null,
    }
  })
  return { user_id: staff.id, status: worstCheckStatus(lines.map((l) => l.status)), lines }
}

export type DueEvent = {
  /** notifications.dedupe_key: one notification per item and milestone, ever. */
  key: string
  user_id: string
  type: StaffCheckType
  kind: "missing" | "expiring" | "expired"
  due: string | null
}

/**
 * Milestones the daily job tells the staff member about. Keys are stable, so running the job twice
 * (or every day) notifies once per item and milestone; a renewal is a new item, so a new cycle.
 * "Not verified" is for managers only (digest).
 */
export function dueEvents(status: StaffComplianceStatus): DueEvent[] {
  const out: DueEvent[] = []
  for (const l of status.lines) {
    if (l.status === "missing" && l.required) {
      out.push({ key: `compliance:missing:${status.user_id}:${l.type}`, user_id: status.user_id, type: l.type, kind: "missing", due: null })
    } else if ((l.status === "expiring" || l.status === "expired") && l.item) {
      out.push({ key: `compliance:${l.item.id}:${l.status}`, user_id: status.user_id, type: l.type, kind: l.status, due: l.due })
    }
  }
  return out
}

export type ComplianceCounts = Record<Exclude<CheckStatus, "ok">, number>

/** Lines that need attention across the team (the digest and the overview's counters). */
export function countIssues(statuses: StaffComplianceStatus[]): ComplianceCounts {
  const c: ComplianceCounts = { expiring: 0, unverified: 0, missing: 0, expired: 0 }
  for (const s of statuses) for (const l of s.lines) if (l.status !== "ok") c[l.status]++
  return c
}

/** Free text must not carry AHV/AVS numbers (756 + 10 digits, with or without separators). */
export const AHV_IN_TEXT = /756[.\s-]?\d{4}[.\s-]?\d{4}[.\s-]?\d{2}/
