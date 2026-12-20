import type { CheckStatus, CriminalRecordResult, StaffCheckLine, StaffCheckType } from "@/lib/staff-compliance"

/** staff_compliance_items row. Sensitive (staff_checks, D6). */
export type StaffComplianceItem = {
  id: string
  tenant_id: string
  user_id: string
  type: StaffCheckType
  title: string
  issued_on: string
  expires_on: string | null
  verified_by: string | null
  verified_at: string | null
  result: CriminalRecordResult | null
  notes: string | null
  created_at: string
  updated_at: string
}

export type ComplianceFile = { id: string; name: string; url: string | null; created_at: string }

export type ComplianceItemView = StaffComplianceItem & {
  verified_by_name: string | null
  status: Exclude<CheckStatus, "missing">
  /** Never set for criminal-record types (no files are stored for them). */
  files: ComplianceFile[]
  can_attach: boolean
}

export type StaffComplianceView = {
  user_id: string
  name: string
  role_name: string | null
  status: CheckStatus
  lines: StaffCheckLine<ComplianceItemView>[]
  /** Every item, newest first (history incl. renewed ones). */
  items: ComplianceItemView[]
}

/** One line of the team overview (only lines that need attention). */
export type ComplianceOverviewRow = {
  user_id: string
  name: string
  role_name: string | null
  type: StaffCheckType
  required: boolean
  status: Exclude<CheckStatus, "ok">
  due: string | null
  item_id: string | null
}

export type NewHireRow = {
  user_id: string
  name: string
  role_name: string | null
  position_name: string | null
  start_date: string
  status: CheckStatus
  checks: { type: StaffCheckType; status: CheckStatus; due: string | null }[]
}

export type ComplianceDailyResult = { tenants: number; staff_notified: number; digests: number }
