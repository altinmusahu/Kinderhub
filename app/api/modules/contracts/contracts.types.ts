export const CONTRACT_STATUSES = ["draft", "sent", "partially_signed", "signed", "void"] as const
export type ContractStatus = typeof CONTRACT_STATUSES[number]

export const CONTRACT_STATUS_LABELS: Record<ContractStatus, string> = {
  draft: "Draft", sent: "Sent", partially_signed: "Partially signed", signed: "Signed", void: "Void",
}

/** Values written before 20261220140300; read as the new ones until the mapping is re-run. */
const LEGACY_STATUS: Record<string, ContractStatus> = {
  "Pending Signature": "sent", Signed: "signed", Cancelled: "void",
}

export function normaliseContractStatus(value: string | null | undefined): ContractStatus {
  if (value && (CONTRACT_STATUSES as readonly string[]).includes(value)) return value as ContractStatus
  return (value && LEGACY_STATUS[value]) || "draft"
}

/** A guardian can still sign. */
export const SIGNABLE_STATUSES: readonly ContractStatus[] = ["sent", "partially_signed"]

export type Contract = {
  id: string
  tenant_id: string
  family_id: string
  kid_id: string
  template_id: string
  contract_number: string
  generated_pdf: string   // storage path in "contracts" bucket (the rendered text)
  status: ContractStatus
  valid_from: string      // DATE
  valid_until: string | null
  created_at: string
  booking_id: string | null
  sent_at: string | null
  signed_at: string | null
  signed_document_id: string | null
  monthly_fee_minor: number | null
  currency_id: string | null
}

export type ContractWithRelations = Contract & {
  family_name: string | null
  kid_firstname: string | null
  kid_lastname: string | null
  template_name: string | null
}

export type CreateContractDto = {
  tenant_id: string
  family_id: string
  kid_id: string
  template_id: string
  contract_number: string
  generated_pdf: string
  status: ContractStatus
  valid_from: string
  valid_until: string | null
  booking_id?: string | null
  monthly_fee_minor?: number | null
  currency_id?: string | null
}

export type UpdateContractDto = Partial<Pick<Contract, "status" | "generated_pdf" | "sent_at" | "signed_at" | "signed_document_id">>

export type ContractSignature = {
  id: string
  tenant_id: string
  contract_id: string
  parent_id: string
  signed_name: string
  signed_at: string
  ip: string | null
  user_agent: string | null
}

/** A guardian who has to sign, and whether they have. */
export type ContractSigner = {
  parent_id: string
  name: string
  email: string | null
  signed_at: string | null
  signed_name: string | null
}

export type ContractView = ContractWithRelations & {
  signers: ContractSigner[]
  monthly_fee_label: string | null
}

/** What a guardian sees on /p/<token>. */
export type ContractParentView = {
  purposes: import("@/lib/consent").Purpose[]
  kita_name: string | null
  contract_number: string
  kid_name: string
  guardian_name: string
  body: string
  valid_from: string
  valid_until: string | null
  days: string | null
  care_percentage: number | null
  monthly_fee_label: string | null
  signers: { name: string; signed: boolean }[]
}

export type SendResult = {
  links: { parent_id: string; name: string; url: string; expires_at: string; emailed: boolean }[]
  capacity_warning: string | null
}
