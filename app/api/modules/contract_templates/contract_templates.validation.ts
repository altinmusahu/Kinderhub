import { z } from "zod"
import { APP_LANGUAGES, DEFAULT_LANGUAGE } from "@/lib/locale"

export const createContractTemplateSchema = z.object({
  name:       z.string().min(1, "Name is required"),
  type:       z.string().min(1, "Type is required"),
  body:       z.string().min(1, "Body is required"),
  language:   z.enum(APP_LANGUAGES).default(DEFAULT_LANGUAGE),
  is_default: z.boolean().default(false),
  is_active:  z.boolean().default(true),
})

// .partial() keeps .default() values, which would reset the language on every edit: no defaults here.
export const updateContractTemplateSchema = z.object({
  name:       z.string().min(1, "Name is required"),
  type:       z.string().min(1, "Type is required"),
  body:       z.string().min(1, "Body is required"),
  language:   z.enum(APP_LANGUAGES),
  is_default: z.boolean(),
  is_active:  z.boolean(),
}).partial()

export type CreateContractTemplateInput = z.infer<typeof createContractTemplateSchema>
export type UpdateContractTemplateInput = z.infer<typeof updateContractTemplateSchema>
