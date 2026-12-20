import type { AppLanguage } from "@/lib/locale"

export type ContractTemplate = {
  id: string
  tenant_id: string
  name: string
  type: string
  body: string
  /** The language the template is written in (de/fr/it/en); contracts render dates, days and fees in it. */
  language: AppLanguage
  is_default: boolean
  is_active: boolean
  created_at: string
  updated_at: string
}

export type CreateContractTemplateDto = {
  tenant_id: string
  name: string
  type: string
  body: string
  language: AppLanguage
  is_default: boolean
  is_active: boolean
}

export type UpdateContractTemplateDto = Partial<Omit<CreateContractTemplateDto, "tenant_id">>
